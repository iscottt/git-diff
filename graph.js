const { runGit } = require('./git');

/**
 * 取提交图用的数据：hash + 父提交 + 作者 + 时间 + 标题。
 * 用 --topo-order 保证“父提交永远排在子提交之后”，泳道分配依赖这个性质。
 */
async function listGraphCommits(repo, limit) {
  const out = await runGit(
    [
      'log',
      '--topo-order',
      '--parents',
      `-n${limit || 200}`,
      '--date=format:%m-%d %H:%M',
      '--pretty=format:%H%x1f%P%x1f%an%x1f%ad%x1f%s%x1e'
    ],
    repo
  );

  return out
    .toString('utf8')
    .split('\x1e')
    .map((s) => s.replace(/^\n+/, ''))
    .filter(Boolean)
    .map((rec) => {
      const [hash, parents, author, date, subject] = rec.split('\x1f');
      return {
        hash: hash,
        parents: parents ? parents.split(' ').filter(Boolean) : [],
        author: author || '',
        date: date || '',
        subject: subject || '(无提交说明)',
        refs: []
      };
    });
}

/** 分支 / 远程分支 / 标签，用来在提交行右侧挂徽标（for-each-ref 不支持 %x1f，改用空格分隔） */
async function listRefs(repo) {
  let out;
  try {
    out = await runGit(['for-each-ref', '--format=%(objectname) %(refname)', 'refs/heads', 'refs/remotes', 'refs/tags'], repo);
  } catch (e) {
    return { bySha: {}, head: '' };
  }

  const map = {};
  let head = '';
  out
    .toString('utf8')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
    .forEach((rec) => {
      const gap = rec.indexOf(' ');
      if (gap < 0) return;
      const sha = rec.slice(0, gap);
      const full = rec.slice(gap + 1);
      if (!sha || !full) return;
      let kind = 'tag';
      let name = full;
      if (full.indexOf('refs/heads/') === 0) {
        kind = 'head';
        name = full.slice('refs/heads/'.length);
      } else if (full.indexOf('refs/remotes/') === 0) {
        kind = 'remote';
        name = full.slice('refs/remotes/'.length);
        if (/\/HEAD$/.test(name)) return; // origin/HEAD 没意义
      } else if (full.indexOf('refs/tags/') === 0) {
        kind = 'tag';
        name = full.slice('refs/tags/'.length);
      }
      (map[sha] = map[sha] || []).push({ name, kind });
    });

  try {
    const b = await runGit(['rev-parse', '--abbrev-ref', 'HEAD'], repo);
    head = b.toString('utf8').trim();
  } catch (e) {
    head = '';
  }

  return { bySha: map, head };
}

/**
 * 泳道分配（greedy slot 算法）：
 * slots[lane] 存“这条泳道接下来要连到的提交”，走完该提交后它的第一父继承这条泳道，
 * 其余父提交各自占一条空闲泳道。超过 maxLanes 的部分压到最后一列，避免图形无限变宽。
 */
function layoutGraph(commits, options) {
  const opts = options || {};
  const laneCap = Math.max(1, opts.maxLanes || 8);

  const index = new Map();
  for (let i = 0; i < commits.length; i++) index.set(commits[i].hash, i);

  const slots = [];
  const rows = [];

  for (let i = 0; i < commits.length; i++) {
    const c = commits[i];
    const parents = c.parents || [];

    let lane = slots.indexOf(c.hash);
    if (lane < 0) {
      lane = slots.indexOf(null);
      if (lane < 0) {
        if (slots.length < laneCap) {
          lane = slots.length;
          slots.push(null);
        } else {
          lane = laneCap - 1;
        }
      }
    }

    slots[lane] = parents.length ? parents[0] : null;

    for (let k = 1; k < parents.length; k++) {
      const p = parents[k];
      if (slots.indexOf(p) >= 0) continue;
      let free = -1;
      for (let s = 0; s < slots.length; s++) {
        if (slots[s] === null && s !== lane) {
          free = s;
          break;
        }
      }
      if (free < 0) {
        if (slots.length < laneCap) {
          free = slots.length;
          slots.push(null);
        } else {
          free = laneCap - 1;
        }
      }
      slots[free] = p;
    }

    // 两条泳道指向同一个后续提交时，只保留号小的那条，号大的到这里断掉
    const target = slots[lane];
    if (target) {
      for (let s = 0; s < slots.length; s++) {
        if (s === lane || slots[s] !== target) continue;
        if (s < lane) {
          slots[lane] = null;
          break;
        }
        slots[s] = null;
      }
    }

    rows.push({ hash: c.hash, lane: lane });
  }

  // 边：子提交 → 父提交。父提交落在窗口外（to = -1）时画到列表底部即可。
  const edges = [];
  for (let i = 0; i < commits.length; i++) {
    const parents = commits[i].parents || [];
    for (let k = 0; k < parents.length; k++) {
      const p = parents[k];
      const j = index.has(p) ? index.get(p) : -1;
      edges.push({
        from: i,
        to: j,
        laneFrom: rows[i].lane,
        laneTo: j >= 0 ? rows[j].lane : rows[i].lane,
        parent: p
      });
    }
  }

  let laneCount = 1;
  for (let i = 0; i < rows.length; i++) laneCount = Math.max(laneCount, rows[i].lane + 1);
  for (let i = 0; i < edges.length; i++) laneCount = Math.max(laneCount, edges[i].laneTo + 1);

  return { rows: rows, edges: edges, laneCount: Math.min(laneCount, laneCap) };
}

/** 组装给 webview 的完整数据 */
async function buildGraphData(repo, limit) {
  const commits = await listGraphCommits(repo, limit || 200);
  const { bySha, head } = await listRefs(repo);
  for (let i = 0; i < commits.length; i++) {
    commits[i].refs = bySha[commits[i].hash] || [];
  }
  return { commits: commits, layout: layoutGraph(commits), head: head };
}

module.exports = {
  listGraphCommits,
  listRefs,
  layoutGraph,
  buildGraphData
};