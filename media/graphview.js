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
  // 徽标小图标：分支 / 远程 / 标签
  var ICON_BRANCH =
    '<svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.2" ' +
    'stroke-linecap="round" stroke-linejoin="round"><circle cx="3.2" cy="2.6" r="1.4"/><circle cx="3.2" cy="9.4" r="1.4"/>' +
    '<circle cx="8.8" cy="4.6" r="1.4"/><path d="M3.2 4v4"/><path d="M8.8 6c0 1.9-1.5 3.4-3.4 3.4H3.2"/></svg>';
  var ICON_CLOUD =
    '<svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.2" ' +
    'stroke-linejoin="round"><path d="M3.7 8.8h5a2 2 0 0 0 .3-4 2.9 2.9 0 0 0-5.5-.7 2 2 0 0 0 .2 4.7z"/></svg>';
  var ICON_TAG =
    '<svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.2" ' +
    'stroke-linejoin="round"><path d="M2.2 2.6h3.3L9.8 6.9 7 9.7 2.2 4.9z"/><circle cx="4" cy="4.4" r=".75" ' +
    'fill="currentColor" stroke="none"/></svg>';
  var ICON_PERSON =
    '<svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.1" ' +
    'stroke-linecap="round"><circle cx="6" cy="4" r="2.1"/><path d="M2.2 10.2c0-2 1.7-3.4 3.8-3.4s3.8 1.4 3.8 3.4"/></svg>';
  var ICON_CLOCK =
    '<svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.1" ' +
    'stroke-linecap="round"><circle cx="6" cy="6" r="4.2"/><path d="M6 3.6V6l1.9 1.1"/></svg>';
  var REF_ICON = { head: ICON_BRANCH, remote: ICON_CLOUD, tag: ICON_TAG };


  var els = {};
  var state = { commits: [], layout: null, head: '', repo: '', active: null };

  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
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
    els.card = document.createElement('div');
    els.card.className = 'gv-card';
    document.body.appendChild(els.card);

    var scroller = document.querySelector('.gv-scroll');
    if (scroller) scroller.addEventListener('scroll', hideCard, { passive: true });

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
    var lastX = (state.layout.laneCount - 1) * gap + gap / 2 + 1;
    var graphW = Math.max(14, Math.round(lastX + 6));
    var totalH = state.commits.length * ROW_H;

    state.commits.forEach(function (c, i) {
      var row = document.createElement('div');
      row.className = 'gv-row' + (c.hash === state.active ? ' active' : '') + (i === 0 ? ' newest' : '');
      row.dataset.sha = c.hash;
      row.style.paddingLeft = graphW + 'px';

      var msg = document.createElement('span');
      msg.className = 'gv-msg';

      var subject = document.createElement('span');
      subject.className = 'gv-subject';
      subject.textContent = c.subject;

      var refs = document.createElement('span');
      refs.className = 'gv-refs';
      (c.refs || []).forEach(function (r) {
        var b = document.createElement('span');
        b.className = 'gv-ref ' + r.kind;
        b.innerHTML = (REF_ICON[r.kind] || '') + '<span>' + escapeHtml(r.name) + '</span>';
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

      msg.appendChild(subject);
      if ((c.refs || []).length) msg.appendChild(refs);
      msg.appendChild(author);

      row.appendChild(msg);
      row.appendChild(copy);

      row.addEventListener('mouseenter', function () {
        clearTimeout(hoverTimer);
        hoverTimer = setTimeout(function () {
          showCard(row, c);
        }, 220);
      });
      row.addEventListener('mouseleave', function () {
        clearTimeout(hoverTimer);
        hideCard();
      });

      row.addEventListener('click', function () {
        state.active = c.hash;
        markActive();
        vscodeApi.postMessage({ type: 'open', sha: c.hash });
      });

      els.rows.appendChild(row);
    });

    drawGraph(gap, graphW, totalH);
  }

  var hoverTimer = 0;

  function hideCard() {
    clearTimeout(hoverTimer);
    if (els.card) els.card.classList.remove('on');
  }

  function refPill(r) {
    var b = document.createElement('span');
    b.className = 'gv-ref ' + r.kind;
    b.innerHTML = (REF_ICON[r.kind] || '') + '<span>' + escapeHtml(r.name) + '</span>';
    return b;
  }

  function showCard(row, c) {
    var card = els.card;
    if (!card) return;

    card.innerHTML = '';

    var head = document.createElement('div');
    head.className = 'gv-card-head';
    head.innerHTML =
      ICON_PERSON + '<b>' + escapeHtml(c.author) + '</b>' + ICON_CLOCK + '<span>' + escapeHtml(c.date) + '</span>';
    card.appendChild(head);

    var subj = document.createElement('div');
    subj.className = 'gv-card-subject';
    subj.textContent = c.subject;
    card.appendChild(subj);

    if ((c.refs || []).length) {
      var refs = document.createElement('div');
      refs.className = 'gv-card-refs';
      c.refs.forEach(function (r) {
        refs.appendChild(refPill(r));
      });
      card.appendChild(refs);
    }

    var sha = document.createElement('div');
    sha.className = 'gv-card-sha';
    sha.innerHTML = ICON_COPY + '<span>' + escapeHtml(shortSha(c.hash)) + '</span>';
    card.appendChild(sha);

    card.style.left = '6px';
    card.style.width = '';
    card.classList.add('on');

    // 先显示再量尺寸，超宽/超底边时收一下
    var maxW = window.innerWidth - 12;
    if (card.offsetWidth > maxW) card.style.width = maxW + 'px';

    var rect = row.getBoundingClientRect();
    var h = card.offsetHeight;
    var top = rect.bottom + 4;
    if (top + h > window.innerHeight - 4) top = Math.max(4, rect.top - h - 4);
    card.style.top = top + 'px';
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
      p.setAttribute('stroke-width', '1.6');
      p.setAttribute('stroke-linecap', 'round');
      svg.appendChild(p);
    });

    var mergeByHash = {};
    state.commits.forEach(function (c) {
      mergeByHash[c.hash] = (c.parents || []).length > 1;
    });

    state.layout.rows.forEach(function (r, i) {
      var circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      var cy = String(i * ROW_H + ROW_H / 2);
      circle.setAttribute('cx', String(xOf(r.lane)));
      circle.setAttribute('cy', cy);
      if (mergeByHash[r.hash]) {
        // 合并提交：空心圆环
        circle.setAttribute('r', '4');
        circle.setAttribute('fill', 'var(--vscode-sideBar-background, #1f1f1f)');
        circle.setAttribute('stroke', laneColor(r.lane));
        circle.setAttribute('stroke-width', '2');
      } else {
        // 普通提交：实心点
        circle.setAttribute('r', '3.2');
        circle.setAttribute('fill', laneColor(r.lane));
        circle.setAttribute('stroke', 'var(--vscode-sideBar-background, #1f1f1f)');
        circle.setAttribute('stroke-width', '1');
      }
      svg.appendChild(circle);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();