/* Git Split Diff —— SCM 侧边栏里的提交图 */
(function () {
  'use strict';

  var vscodeApi =
    typeof acquireVsCodeApi === 'function'
      ? acquireVsCodeApi()
      : { postMessage: function () {}, getState: function () {}, setState: function () {} };

  var ROW_H = 22;
  var PALETTE = ['c0', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7'];

  var els = {};
  var state = { commits: [], layout: null, head: '', repo: '', active: null };

  function $(id) {
    return document.getElementById(id);
  }

  function shortSha(sha) {
    return (sha || '').slice(0, 7);
  }

  function laneGap(laneCount) {
    var cap = 64;
    return Math.max(7, Math.min(14, Math.floor(cap / Math.max(1, laneCount))));
  }

  function laneColor(lane) {
    return 'var(--gv-' + PALETTE[lane % PALETTE.length] + ')';
  }

  function boot() {
    els.copy = $('gvCopy');
    els.count = $('gvCount');
    els.wrap = $('gvWrap');
    els.edges = $('gvEdges');
    els.rows = $('gvRows');
    els.empty = $('gvEmpty');

    els.copy.addEventListener('click', function () {
      var sha = state.active || state.head || (state.commits[0] && state.commits[0].hash) || '';
      if (!sha) return;
      vscodeApi.postMessage({ type: 'copy', text: shortSha(sha) });
    });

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
    if (msg.type === 'copied') {
      els.copy.classList.add('copied');
      els.copy.textContent = '已复制';
      clearTimeout(els.copy._t);
      els.copy._t = setTimeout(function () {
        els.copy.classList.remove('copied');
        els.copy.textContent = '复制 ID';
      }, 1200);
      return;
    }
    if (msg.type === 'error') {
      els.empty.hidden = false;
      els.empty.textContent = msg.message || '读取提交图失败';
    }
  }

  function render() {
    els.count.textContent = state.head ? state.head + ' · ' + state.commits.length : String(state.commits.length);
    els.copy.disabled = !state.commits.length;
    var activeSha = state.active || state.head || (state.commits[0] && state.commits[0].hash) || '';
    els.copy.title = activeSha ? '复制提交 ID：' + shortSha(activeSha) : '复制提交的短 ID';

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
    var graphW = Math.max(16, state.layout.laneCount * gap + 4);
    var totalH = state.commits.length * ROW_H;

    state.commits.forEach(function (c, i) {
      var row = document.createElement('div');
      row.className = 'gv-row' + (c.hash === state.active ? ' active' : '') + (i === 0 ? ' newest' : '');
      row.dataset.sha = c.hash;
      row.style.paddingLeft = graphW + 9 + 'px';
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

      row.appendChild(subject);
      row.appendChild(refs);
      row.appendChild(author);

      row.addEventListener('click', function () {
        state.active = c.hash;
        markActive();
        els.copy.title = '复制提交 ID：' + shortSha(c.hash);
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