/* 验证提交图：泳道算法 + 真实仓库取数（含合并提交） */
const assert = require('assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { layoutGraph, buildGraphData } = require('../graph');

/* ------------------------------ 纯函数部分 ------------------------------ */

// 1. 线性历史：全在 0 号道，逐行相接
(function () {
  const commits = [
    { hash: 'c3', parents: ['c2'] },
    { hash: 'c2', parents: ['c1'] },
    { hash: 'c1', parents: [] }
  ];
  const { rows, edges, laneCount } = layoutGraph(commits);
  assert.deepStrictEqual(rows.map((r) => r.lane), [0, 0, 0], '线性历史应占一条道');
  assert.strictEqual(laneCount, 1);
  assert.strictEqual(edges.length, 2);
  assert.ok(edges.every((e) => e.to === e.from + 1), '父提交紧接在下一行');
})();

// 2. 合并提交：第一父继承当前道，第二父另开一条道，并在父提交处并回去
(function () {
  const commits = [
    { hash: 'm', parents: ['a', 'b'] }, // m 合并了 a 和 b
    { hash: 'a', parents: ['base'] },
    { hash: 'b', parents: ['base'] },
    { hash: 'base', parents: [] }
  ];
  const { rows, edges, laneCount } = layoutGraph(commits);
  assert.strictEqual(rows[0].lane, 0, 'tip 在 0 号道');
  assert.strictEqual(rows[1].lane, 0, '第一父延续 0 号道');
  assert.strictEqual(rows[2].lane, 1, '第二父另开 1 号道');
  assert.strictEqual(rows[3].lane, 0, '共同祖先回到主干道');
  assert.strictEqual(laneCount, 2);

  const mergeEdges = edges.filter((e) => e.from === 0);
  assert.strictEqual(mergeEdges.length, 2);
  assert.strictEqual(mergeEdges[1].laneTo, 1, '合并线要跨道');
  // b → base 这条边是跨道的（1 → 0），画出来就是那条回归曲线
  const backEdge = edges.find((e) => e.from === 2);
  assert.strictEqual(backEdge.laneFrom, 1);
  assert.strictEqual(backEdge.laneTo, 0);
})();

// 3. 分支结束后泳道要能回收复用，不能一路变宽
(function () {
  const commits = [
    { hash: 'x1', parents: ['x2'] },
    { hash: 'x2', parents: ['baseA'] },
    { hash: 'y1', parents: ['y2'] },
    { hash: 'y2', parents: ['baseA'] },
    { hash: 'baseA', parents: [] }
  ];
  const { rows, laneCount } = layoutGraph(commits);
  assert.strictEqual(laneCount, 2, '两条独立分支应复用两条道，实际 ' + laneCount);
  assert.deepStrictEqual(rows.map((r) => r.lane), [0, 0, 1, 1, 0], '第二条分支借用 1 号道，最后并回主干');
})();

// 4. 泳道数封顶，超出压到最后一列而不是无限变宽
(function () {
  const commits = [];
  for (let i = 0; i < 6; i++) commits.push({ hash: 'm' + i, parents: ['p' + i, 'q' + i] });
  commits.push({ hash: 'p0', parents: [] });
  const { laneCount, rows } = layoutGraph(commits, { maxLanes: 3 });
  assert.strictEqual(laneCount, 3);
  assert.ok(rows.every((r) => r.lane < 3));
})();

// 5. 父提交超出窗口：to = -1，但仍要有边（画到列表底）
(function () {
  const { edges } = layoutGraph([{ hash: 'only', parents: ['outside'] }]);
  assert.strictEqual(edges.length, 1);
  assert.strictEqual(edges[0].to, -1);
})();

/* ------------------------------ 真实仓库部分 ---------------------------- */

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-graph-'));
const sh = (args) => execFileSync('git', args, { cwd: tmp, encoding: 'utf8' });

function commit(file, content, message) {
  const p = path.join(tmp, file);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
  sh(['add', '-A']);
  sh(['commit', '-q', '-m', message]);
  return sh(['rev-parse', 'HEAD']).trim();
}

(async () => {
  sh(['init', '-q', '-b', 'main']);
  sh(['config', 'user.email', 'test@example.com']);
  sh(['config', 'user.name', 'Test']);

  const base = commit('a.txt', 'base\n', 'init');

  // 分支 feature 上做两次提交
  sh(['checkout', '-q', '-b', 'feature']);
  commit('b.txt', 'feature 1\n', 'feat: 分支上的第一个提交');
  const featTip = commit('b.txt', 'feature 2\n', 'feat: 分支上的第二个提交');

  // 回到 main 上做一次提交，再合并 feature
  sh(['checkout', '-q', 'main']);
  commit('c.txt', 'main side\n', 'fix: 主干上的提交');
  sh(['merge', '-q', '--no-ff', '-m', "Merge branch 'feature'", 'feature']);
  const mergeSha = sh(['rev-parse', 'HEAD']).trim();

  const data = await buildGraphData(tmp, 50);
  assert.ok(data.commits.length >= 5, '至少 5 个提交，实际 ' + data.commits.length);
  assert.strictEqual(data.head, 'main');

  const merge = data.commits.find((c) => c.hash === mergeSha);
  assert.ok(merge, '合并提交应存在');
  assert.strictEqual(merge.parents.length, 2, '合并提交有两个父');

  const feat = data.commits.find((c) => c.hash === featTip);
  assert.ok(feat.refs.some((r) => r.name === 'feature' && r.kind === 'head'), 'feature 分支徽标');

  // 合并提交那一行必须跨两条道（这是图上能看到曲线的关键）
  const mergeRow = data.layout.rows.find((r) => r.hash === mergeSha);
  assert.strictEqual(mergeRow.lane, 0);
  const mergeEdges = data.layout.edges.filter((e) => e.from === data.commits.indexOf(merge));
  assert.strictEqual(mergeEdges.length, 2);
  assert.ok(mergeEdges.some((e) => e.laneTo !== 0), '应有一条跨道合并线');

  // 窗口截断：只取 3 条时，最老的可见提交必然有父提交落在窗口外
  const cut = await buildGraphData(tmp, 3);
  assert.strictEqual(cut.commits.length, 3);
  const dangling = cut.layout.edges.filter((e) => e.to === -1);
  assert.ok(dangling.length >= 1, '窗口外的父提交要留一条挂着的线');

  assert.ok(data.layout.laneCount >= 2);

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(
    '提交图全部通过 ✅  提交 ' + data.commits.length + ' 个，泳道 ' + data.layout.laneCount + ' 条，合并线正常'
  );
})().catch((e) => {
  console.error('测试失败：', e);
  process.exit(1);
});