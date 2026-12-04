/* Git Split Diff —— SCM 侧边栏里的提交图 */
(function () {
  'use strict';

  var vscodeApi =
    typeof acquireVsCodeApi === 'function'
      ? acquireVsCodeApi()
      : { postMessage: function () {}, getState: function () {}, setState: function () {} };

  var ROW_H = 22;
  // 复制 / 已复制 图标（12px 线性图标）
  var ICON_COPY =
    '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" ' +
    'stroke-linecap="round" stroke-linejoin="round"><rect x="5.6" y="5.6" width="7.6" height="7.6" rx="1.6"/>' +
    '<path d="M10.4 3.4V3.2a1.2 1.2 0 0 0-1.2-1.2H3.2A1.2 1.2 0 0 0 2 3.2v6a1.2 1.2 0 0 0 1.2 1.2h.2"/></svg>';
  var ICON_DONE =
    '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" ' +
    'stroke-linecap="round" stroke-linejoin="round"><path d="M3.2 8.6l3.1 3.1 6.5-6.6"/></svg>';
  var PALETTE = ['c0', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7'];

  var els = {};
  var state = { commits: [], layout: null, head: '', repo: '', active: null };

  function $(id) {
    return document.getElementById(id);
  }

  function shortSha(sha) {
    return (sha || '').slice(0, 7);
  }

  // 泳道整体压进 ~40px：泳道多时间距自动收窄，少时放宽
  function laneGap(laneCount) {
    var cap = 40;
    return Math.max(5, Math.min(10, Math.floor(cap / Math.max(1, laneCount))));
  }

  function laneColor(lane) {
    return 'var(--gv-' + PALETTE[lane % PALETTE.length] + ')';
  }

  function boot() {
    els.wrap = $('gvWrap');
    els.edges = $('gvEdges');
    els.rows = $('gvRows');
    els.empty = $('gvEmpty');

    window.addEventListener('message', function (ev) {
      onMessage(ev.data);
    });

    vscodeApi.postMessage({ type: 'ready' });
  }

  function onMessage(msg) {
    if (!msg || !msg.type) return;
    if (msg.type === 'data') {
      state.commits = msg.commits || [];
      state.layout = msg.layout || { rows: [], edges: [], laneCount: 1 };
      state.head = msg.head || '';
      state.repo = msg.repo || '';
      render();
      return;
    }
    if (msg.type === 'error') {
      els.empty.hidden = false;
      els.empty.textContent = msg.message || '读取提交图失败';
    }
  }

  function render() {

    els.rows.innerHTML = '';
    if (!state.commits.length) {
      els.empty.hidden = false;
      els.empty.textContent = '还没有提交';
      els.wrap.hidden = true;
      return;
    }
    els.empty.hidden = true;
    els.wrap.hidden = false;

    var gap = laneGap(state.layout.laneCount);
    var graphW = Math.max(14, state.layout.laneCount * gap + 2);
    var totalH = state.commits.length * ROW_H;

    state.commits.forEach(function (c, i) {
      var row = document.createElement('div');
      row.className = 'gv-row' + (c.hash === state.active ? ' active' : '') + (i === 0 ? ' newest' : '');
      row.dataset.sha = c.hash;
      row.style.paddingLeft = graphW + 'px';
      row.title = shortSha(c.hash) + ' · ' + c.author + ' · ' + c.date;

      var subject = document.createElement('span');
      subject.className = 'gv-subject';
      subject.textContent = c.subject;

      var refs = document.createElement('span');
      refs.className = 'gv-refs';
      (c.refs || []).forEach(function (r) {
        var b = document.createElement('span');
        b.className = 'gv-ref ' + r.kind;
        b.textContent = r.name;
        refs.appendChild(b);
      });

      var author = document.createElement('span');
      author.className = 'gv-author';
      author.textContent = c.author;

      var copy = document.createElement('button');
      copy.className = 'gv-rowcopy';
      copy.type = 'button';
      copy.title = '复制提交 ID：' + shortSha(c.hash);
      copy.setAttribute('aria-label', '复制提交 ID');
      copy.innerHTML = ICON_COPY;
      copy.addEventListener('click', function (ev) {
        ev.stopPropagation(); // 不要连带打开双栏面板
        vscodeApi.postMessage({ type: 'copy', text: shortSha(c.hash) });
        copy.innerHTML = ICON_DONE;
        copy.classList.add('done');
        clearTimeout(copy._t);
        copy._t = setTimeout(function () {
          copy.innerHTML = ICON_COPY;
          copy.classList.remove('done');
        }, 1200);
      });

      row.appendChild(subject);
      row.appendChild(refs);
      row.appendChild(author);
      row.appendChild(copy);

      row.addEventListener('click', function () {
        state.active = c.hash;
        markActive();
        vscodeApi.postMessage({ type: 'open', sha: c.hash });
      });

      els.rows.appendChild(row);
    });

    drawGraph(gap, graphW, totalH);
  }

  function markActive() {
    var rows = els.rows.children;
    for (var i = 0; i < rows.length; i++) {
      rows[i].classList.toggle('active', rows[i].dataset.sha === state.active);
    }
  }

  function drawGraph(gap, graphW, totalH) {
    var svg = els.edges;
    svg.setAttribute('viewBox', '0 0 ' + graphW + ' ' + totalH);
    svg.setAttribute('width', String(graphW));
    svg.setAttribute('height', String(totalH));
    svg.innerHTML = '';

    var xOf = function (lane) {
      return Math.round((lane * gap + gap / 2 + 1) * 10) / 10;
    };

    // 先画线再画点，点压在线上
    state.layout.edges.forEach(function (e) {
      var x1 = xOf(e.laneFrom);
      var y1 = e.from * ROW_H + ROW_H / 2;
      var y2 = e.to >= 0 ? e.to * ROW_H + ROW_H / 2 : totalH;
      var x2 = xOf(e.laneTo);
      if (y2 <= y1) return;

      var p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      var mid = (y2 - y1) / 2;
      p.setAttribute('d', 'M ' + x1 + ' ' + y1 + ' C ' + x1 + ' ' + (y1 + mid) + ', ' + x2 + ' ' + (y2 - mid) + ', ' + x2 + ' ' + y2);
      p.setAttribute('fill', 'none');
      p.setAttribute('stroke', laneColor(e.laneTo));
      p.setAttribute('stroke-width', '1.4');
      p.setAttribute('stroke-linecap', 'round');
      svg.appendChild(p);
    });

    state.layout.rows.forEach(function (r, i) {
      var circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      circle.setAttribute('cx', String(xOf(r.lane)));
      circle.setAttribute('cy', String(i * ROW_H + ROW_H / 2));
      circle.setAttribute('r', '3.4');
      circle.setAttribute('fill', laneColor(r.lane));
      circle.setAttribute('stroke', 'var(--vscode-sideBar-background, #1f1f1f)');
      circle.setAttribute('stroke-width', '1.4');
      svg.appendChild(circle);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();