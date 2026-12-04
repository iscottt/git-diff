/* Git Split Diff —— webview 端渲染逻辑 */
(function () {
  'use strict';

  var core = window.SplitDiffCore;
  var vscodeApi =
    typeof acquireVsCodeApi === 'function'
      ? acquireVsCodeApi()
      : { postMessage: function () {}, getState: function () {}, setState: function () {} };

  var ROW_H = 20;
  var els = {};
  var state = {
    repo: '',
    branch: '',
    commits: [],
    files: [],
    sha: null,
    path: null,
    oldPath: null,
    left: '',
    right: '',
    filter: '',
    expanded: new Set(),
    loading: false
  };

  function $(id) {
    return document.getElementById(id);
  }

  function boot() {
    els.fileList = $('fileList');
    els.fileCount = $('fileCount');
    els.fileName = $('fileName');
    els.diffStat = $('diffStat');
    els.commitMeta = $('commitMeta');
    els.placeholder = $('placeholder');
    els.colsHead = $('colsHead');
    els.labelLeft = $('labelLeft');
    els.labelRight = $('labelRight');
    els.scroll = $('scroll');
    els.inner = $('inner');
    els.ribbons = $('ribbons');
    els.rows = $('rows');
    els.copyBtn = $('copyBtn');

    els.copyBtn.addEventListener('click', function () {
      if (!state.sha) return;
      vscodeApi.postMessage({ type: 'copy', text: shortSha(state.sha) });
    });

    window.addEventListener('message', function (ev) {
      onMessage(ev.data);
    });

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && state.currentBlocks && state.currentBlocks.length) {
        drawRibbons(state.currentBlocks);
      }
    });

    if (typeof ResizeObserver === 'function') {
      var ro = new ResizeObserver(function () {
        if (state.currentBlocks && state.currentBlocks.length) drawRibbons(state.currentBlocks);
      });
      ro.observe(els.scroll);
    }

    vscodeApi.postMessage({ type: 'ready' });
  }

  /* ------------------------------ 消息处理 ------------------------------ */

  function onMessage(msg) {
    if (!msg || !msg.type) return;

    if (msg.type === 'init') {
      state.repo = msg.repo || '';
      state.branch = msg.branch || '';
      state.commits = msg.commits || [];

      var want = '';
      if (msg.select && state.commits.some(function (c) { return c.hash === msg.select; })) {
        want = msg.select;
      } else if (state.commits.length) {
        want = state.commits[0].hash;
      }
      if (want) {
        selectCommit(want);
      } else {
        showNotice('这个仓库还没有提交。');
      }
      return;
    }

    if (msg.type === 'copied') {
      showNotice('已复制提交 ID：' + (msg.text || ''));
      var btn = els.copyBtn;
      btn.classList.add('copied');
      btn.textContent = '已复制';
      clearTimeout(btn._t);
      btn._t = setTimeout(function () {
        btn.classList.remove('copied');
        btn.textContent = '复制 ID';
      }, 1200);
      return;
    }

    if (msg.type === 'files') {
      if (msg.sha !== state.sha) return;
      state.files = msg.files || [];
      renderFiles();
      if (state.files.length) selectFile(state.files[0]);
      else showNotice('这次提交没有改动文件（可能是合并提交）。');
      return;
    }

    if (msg.type === 'content') {
      if (msg.sha !== state.sha || msg.path !== state.path) return;
      state.left = msg.left || '';
      state.right = msg.right || '';
      if (msg.binary) {
        showNotice('这是一个二进制文件，无法按文本对比。');
        return;
      }
      if (msg.tooBig) {
        showNotice('文件超过 3MB，已跳过对比。');
        return;
      }
      renderDiff();
      return;
    }

    if (msg.type === 'error') {
      showNotice('出错了：' + msg.message);
    }
  }

  /* ------------------------------ 提交 ------------------------------ */

  function shortSha(sha) {
    return (sha || '').slice(0, 7);
  }

  function selectCommit(sha) {
    state.sha = sha;
    state.files = [];
    state.path = null;
    state.oldPath = null;
    els.copyBtn.disabled = false;
    els.copyBtn.title = '复制提交 ID：' + shortSha(sha);
    renderFiles();
    showNotice('正在读取这次提交的改动…');

    var commit = state.commits.find(function (c) { return c.hash === sha; });
    els.commitMeta.textContent = commit
      ? shortSha(sha) + ' · ' + commit.author + ' · ' + commit.date
      : shortSha(sha);
    vscodeApi.postMessage({ type: 'commit', sha: sha });
  }

  /* ------------------------------ 文件列表 ------------------------------ */

  function renderFiles() {
    els.fileList.innerHTML = '';
    els.fileCount.textContent = state.files.length ? String(state.files.length) : '';

    if (!state.files.length) {
      var empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = '—';
      els.fileList.appendChild(empty);
      return;
    }

    state.files.forEach(function (f) {
      var el = document.createElement('div');
      el.className = 'file' + (f.path === state.path ? ' active' : '');

      var badge = document.createElement('span');
      badge.className = 'badge ' + (f.status || 'M');
      badge.textContent = f.status || 'M';

      var name = document.createElement('span');
      name.className = 'name';
      name.textContent = f.path;
      name.title = f.oldPath ? f.oldPath + ' → ' + f.path : f.path;

      var stat = document.createElement('span');
      stat.className = 'stat';
      if (f.adds === null && f.dels === null) {
        stat.textContent = '';
      } else {
        stat.innerHTML = '';
        var a = document.createElement('span');
        a.className = 'a';
        a.textContent = '+' + (f.adds || 0);
        var d = document.createElement('span');
        d.className = 'd';
        d.textContent = ' -' + (f.dels || 0);
        stat.appendChild(a);
        stat.appendChild(d);
      }

      el.appendChild(badge);
      el.appendChild(name);
      el.appendChild(stat);
      el.addEventListener('click', function () {
        selectFile(f);
      });
      els.fileList.appendChild(el);
    });
  }

  function selectFile(f) {
    state.path = f.path;
    state.oldPath = f.oldPath || null;
    state.expanded = new Set();
    renderFiles();

    els.fileName.textContent = f.path;
    els.diffStat.textContent = '+' + (f.adds || 0) + '  −' + (f.dels || 0);

    showNotice('正在读取文件内容…');
    vscodeApi.postMessage({
      type: 'file',
      sha: state.sha,
      path: f.path,
      oldPath: f.oldPath || null
    });
  }

  /* -------------------------------- 渲染 -------------------------------- */

  function showNotice(text) {
    els.placeholder.hidden = false;
    els.placeholder.innerHTML = '';
    var t = document.createElement('div');
    t.className = 'ph-title';
    t.textContent = 'Git Split Diff';
    var d = document.createElement('div');
    d.className = 'ph-desc';
    d.textContent = text;
    els.placeholder.appendChild(t);
    els.placeholder.appendChild(d);
    els.colsHead.hidden = true;
    els.scroll.hidden = true;
  }

  function renderDiff() {
    var leftLines = core.splitLines(state.left);
    var rightLines = core.splitLines(state.right);
    var ops = core.diff(leftLines, rightLines);
    var built = core.buildRows(ops, { threshold: 16, keep: 3, expanded: state.expanded });
    var rows = built.rows;
    var blocks = built.blocks;

    var hl = window.SplitHighlight;
    var lang = hl ? hl.langOf(state.path) : 'plain';
    var leftHtml = hl ? hl.lines(leftLines, lang) : null;
    var rightHtml = hl ? hl.lines(rightLines, lang) : null;

    var prevTop = els.scroll.scrollTop;
    state.currentBlocks = blocks;
    els.placeholder.hidden = true;
    els.colsHead.hidden = false;
    els.scroll.hidden = false;
    els.labelLeft.textContent = shortSha(state.sha) + '^';
    els.labelRight.textContent = shortSha(state.sha);

    // 行 DOM
    var frag = document.createDocumentFragment();
    rows.forEach(function (row, idx) {
      if (row.kind === 'gap') {
        var gap = document.createElement('div');
        gap.className = 'row gap';
        gap.textContent = '⋯ 展开 ' + row.gap + ' 行未变更内容';
        gap.addEventListener('click', function () {
          state.expanded.add(row.key);
          renderDiff();
        });
        frag.appendChild(gap);
        return;
      }
      var line = document.createElement('div');
      line.className = 'row';

      var lc = document.createElement('div');
      lc.className = 'cell l';
      var lln = document.createElement('span');
      lln.className = 'ln';
      lln.textContent = row.l === null ? '' : String(row.l + 1);
      var lcode = document.createElement('span');
      lcode.className = 'code';
      if (row.l === null) lcode.textContent = '';
      else if (leftHtml) lcode.innerHTML = leftHtml[row.l] || '';
      else lcode.textContent = leftLines[row.l];
      lc.appendChild(lln);
      lc.appendChild(lcode);

      var rc = document.createElement('div');
      rc.className = 'cell r';
      var rln = document.createElement('span');
      rln.className = 'ln';
      rln.textContent = row.r === null ? '' : String(row.r + 1);
      var rcode = document.createElement('span');
      rcode.className = 'code';
      if (row.r === null) rcode.textContent = '';
      else if (rightHtml) rcode.innerHTML = rightHtml[row.r] || '';
      else rcode.textContent = rightLines[row.r];
      rc.appendChild(rln);
      rc.appendChild(rcode);

      line.appendChild(lc);
      line.appendChild(rc);
      frag.appendChild(line);
    });

    els.rows.innerHTML = '';
    els.rows.appendChild(frag);
    state.rows = rows;

    // 布局完成后画连接带
    requestAnimationFrame(function () {
      drawRibbons(blocks);
      els.scroll.scrollTop = prevTop;
    });
  }

  var COLORS = {
    add: { fill: 'var(--add)', stroke: 'var(--add-line)' },
    del: { fill: 'var(--del)', stroke: 'var(--del-line)' },
    mod: { fill: 'var(--mod)', stroke: 'var(--mod-line)' }
  };

  function drawRibbons(blocks) {
    if (!els.ribbons || els.scroll.hidden) return;
    var rowEls = els.rows.children;
    var innerBox = els.inner.getBoundingClientRect();
    var w = els.inner.clientWidth;
    var h = els.rows.offsetHeight;
    if (w <= 0 || h <= 0) return;

    els.inner.style.height = h + 'px';

    // SVG 画在内容坐标系里（跟着 .inner 一起滚动）：
    // 滚动时连接带天然与行同进同退，滚到视口边界由 .scroll 的 overflow 直接裁掉。
    els.ribbons.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
    els.ribbons.setAttribute('width', String(w));
    els.ribbons.setAttribute('height', String(h));
    els.ribbons.style.width = w + 'px';
    els.ribbons.style.height = h + 'px';

    // 行相对 .inner 的纵向偏移（内容坐标，与滚动位置无关）
    var rectAt = function (idx) {
      var el = rowEls[idx];
      if (!el) return null;
      var r = el.getBoundingClientRect();
      return { top: r.top - innerBox.top, bot: r.bottom - innerBox.top };
    };

    var svgNS = 'http://www.w3.org/2000/svg';
    var frag = document.createDocumentFragment();

    blocks.forEach(function (block) {
      var l0 = -1, l1 = -1, r0 = -1, r1 = -1;
      for (var i = block.top; i <= block.bottom; i++) {
        var row = state.rows[i];
        if (!row) continue;
        if (row.l !== null && row.l !== undefined) {
          if (l0 < 0) l0 = i;
          l1 = i;
        }
        if (row.r !== null && row.r !== undefined) {
          if (r0 < 0) r0 = i;
          r1 = i;
        }
      }
      if (l0 < 0 && r0 < 0) return;

      var fallback = rectAt(block.top) || { top: 0, bot: 0 };
      var lTop = l0 < 0 ? fallback : rectAt(l0);
      var lBot = l0 < 0 ? fallback : rectAt(l1);
      var rTop = r0 < 0 ? lTop : rectAt(r0);
      var rBot = r0 < 0 ? rTop : rectAt(r1);

      var yLtop = lTop ? lTop.top : fallback.top;
      var yLbot = lBot ? lBot.bot : fallback.bot;
      var yRtop = rTop ? rTop.top : yLtop;
      var yRbot = rBot ? rBot.bot : yRtop;

      var color = COLORS[block.kind] || COLORS.mod;
      var d = ribbonPath(w, yLtop, yLbot, yRtop, yRbot);
      if (!d) return;

      var path = document.createElementNS(svgNS, 'path');
      path.setAttribute('d', d);
      path.setAttribute('fill', color.fill);
      path.setAttribute('stroke', color.stroke);
      path.setAttribute('stroke-width', '1');
      frag.appendChild(path);

      // 块首的强调竖线：左侧有内容画在左边缘，纯新增画在右栏左边缘
      var accentX = l0 >= 0 ? 0 : w / 2;
      var accentTop = l0 >= 0 ? yLtop : yRtop;
      var accentBot = l0 >= 0 ? yLbot : yRbot;
      if (accentBot - accentTop > 0.5) {
        var bar = document.createElementNS(svgNS, 'rect');
        bar.setAttribute('x', String(accentX));
        bar.setAttribute('y', String(accentTop));
        bar.setAttribute('width', '3');
        bar.setAttribute('height', String(accentBot - accentTop));
        bar.setAttribute('fill', color.stroke);
        frag.appendChild(bar);
      }
    });

    els.ribbons.innerHTML = '';
    els.ribbons.appendChild(frag);
  }

  /* --------------------------- 连接带路径计算 --------------------------- */

  var GUTTER = 56; // 中间过渡带的宽度（px），比栏间缝略宽，过渡更舒缓
  var CORNER = 7;  // 外侧圆角

  function ribbonPath(w, yLtop, yLbot, yRtop, yRbot) {
    var hasL = yLbot - yLtop > 0.5;
    var hasR = yRbot - yRtop > 0.5;
    if (!hasL && !hasR) return '';

    // 只有一侧有内容：直接画圆角矩形，不做过渡
    if (!hasL) return roundedRect(w / 2, yRtop, w / 2, yRbot - yRtop);
    if (!hasR) return roundedRect(0, yLtop, w / 2, yLbot - yLtop);

    var mid = w / 2;
    var half = Math.min(GUTTER / 2, w / 4);
    var xL = mid - half;
    var xR = mid + half;
    var c = (xR - xL) * 0.5; // 贝塞尔控制点偏移，形成缓入缓出的 S 形

    var rl = Math.min(CORNER, (yLbot - yLtop) / 2);
    var rr = Math.min(CORNER, (yRbot - yRtop) / 2);

    var d = '';
    // 起点：左栏外侧上边
    d += 'M 0 ' + n(yLtop + rl) + ' ';
    d += 'Q 0 ' + n(yLtop) + ' ' + n(rl) + ' ' + n(yLtop) + ' ';
    d += 'L ' + n(xL) + ' ' + n(yLtop) + ' ';
    // 顶部过渡：从左栏平滑爬到右栏
    d += 'C ' + n(xL + c) + ' ' + n(yLtop) + ', ' + n(xR - c) + ' ' + n(yRtop) + ', ' + n(xR) + ' ' + n(yRtop) + ' ';
    // 右栏外侧上边 + 右边缘
    d += 'L ' + n(w - rr) + ' ' + n(yRtop) + ' ';
    d += 'Q ' + n(w) + ' ' + n(yRtop) + ' ' + n(w) + ' ' + n(yRtop + rr) + ' ';
    d += 'L ' + n(w) + ' ' + n(yRbot - rr) + ' ';
    d += 'Q ' + n(w) + ' ' + n(yRbot) + ' ' + n(w - rr) + ' ' + n(yRbot) + ' ';
    // 底部过渡：从右栏平滑收回左栏
    d += 'L ' + n(xR) + ' ' + n(yRbot) + ' ';
    d += 'C ' + n(xR - c) + ' ' + n(yRbot) + ', ' + n(xL + c) + ' ' + n(yLbot) + ', ' + n(xL) + ' ' + n(yLbot) + ' ';
    // 左栏外侧下边 + 左下角
    d += 'L ' + n(rl) + ' ' + n(yLbot) + ' ';
    d += 'Q 0 ' + n(yLbot) + ' 0 ' + n(yLbot - rl) + ' ';
    d += 'Z';
    return d;
  }

  function roundedRect(x, y, w, h) {
    var r = Math.min(CORNER, w / 2, h / 2);
    var d = '';
    d += 'M ' + n(x + r) + ' ' + n(y) + ' ';
    d += 'L ' + n(x + w - r) + ' ' + n(y) + ' ';
    d += 'Q ' + n(x + w) + ' ' + n(y) + ' ' + n(x + w) + ' ' + n(y + r) + ' ';
    d += 'L ' + n(x + w) + ' ' + n(y + h - r) + ' ';
    d += 'Q ' + n(x + w) + ' ' + n(y + h) + ' ' + n(x + w - r) + ' ' + n(y + h) + ' ';
    d += 'L ' + n(x + r) + ' ' + n(y + h) + ' ';
    d += 'Q ' + n(x) + ' ' + n(y + h) + ' ' + n(x) + ' ' + n(y + h - r) + ' ';
    d += 'L ' + n(x) + ' ' + n(y + r) + ' ';
    d += 'Q ' + n(x) + ' ' + n(y) + ' ' + n(x + r) + ' ' + n(y) + ' ';
    d += 'Z';
    return d;
  }

  function n(v) {
    return Math.round(v * 10) / 10;
  }

  window.__splitDiffPreview = onMessage;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();