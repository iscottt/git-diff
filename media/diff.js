/*
 * SplitDiffCore —— 行级 diff 与并排渲染所需的数据结构
 * 纯函数，无依赖：既在 webview 里跑，也能被 node 单测直接 require。
 *
 * 输出：
 *   diff(a, b)        -> ops: [{ t: '=' | '-' | '+', a, b }]
 *   buildRows(ops, o) -> { rows: [{ l, r, kind, gap }], blocks: [{ top, bottom, kind }] }
 */
(function (global) {
  'use strict';

  var MAX_EDIT_DISTANCE = 2000; // 编辑距离超过此值就退化为整块替换，避免内存和耗时失控

  function myers(a, b) {
    var n = a.length;
    var m = b.length;
    if (n === 0 && m === 0) return [];
    if (n === 0) return b.map(function (_, i) { return { t: '+', a: 0, b: i }; });
    if (m === 0) return a.map(function (_, i) { return { t: '-', a: i, b: 0 }; });

    var max = n + m;
    var off = max;
    var v = new Int32Array(2 * max + 3);
    var trace = []; // 每轮只存当前 k 窗口 [-d, d]，避免 O(max^2) 内存
    var found = -1;
    var dLimit = Math.min(max, MAX_EDIT_DISTANCE);

    for (var d = 0; d <= dLimit; d++) {
      trace.push(v.slice(off - d, off + d + 1));
      for (var k = -d; k <= d; k += 2) {
        var x;
        if (k === -d || (k !== d && v[off + k - 1] < v[off + k + 1])) {
          x = v[off + k + 1];
        } else {
          x = v[off + k - 1] + 1;
        }
        var y = x - k;
        while (x < n && y < m && a[x] === b[y]) { x++; y++; }
        v[off + k] = x;
        if (x >= n && y >= m) { found = d; break; }
      }
      if (found >= 0) break;
    }

    if (found < 0) return null; // 编辑距离过大，交给上层退化处理

    // 回溯
    var ops = [];
    var px = n;
    var py = m;
    for (var dd = found; dd > 0; dd--) {
      var vv = trace[dd];
      var kk = px - py;
      var prevK;
      if (kk === -dd || (kk !== dd && vv[kk - 1 + dd] < vv[kk + 1 + dd])) prevK = kk + 1;
      else prevK = kk - 1;
      var prevX = vv[prevK + dd];
      var prevY = prevX - prevK;
      while (px > prevX && py > prevY) {
        ops.push({ t: '=', a: px - 1, b: py - 1 });
        px--; py--;
      }
      if (px === prevX) {
        ops.push({ t: '+', a: px, b: py - 1 });
        py--;
      } else {
        ops.push({ t: '-', a: px - 1, b: py });
        px--;
      }
    }
    while (px > 0 && py > 0) {
      ops.push({ t: '=', a: px - 1, b: py - 1 });
      px--; py--;
    }
    return ops.reverse();
  }

  function diff(a, b) {
    // 先剥掉公共前后缀，明显减少 Myers 的搜索规模
    var start = 0;
    while (start < a.length && start < b.length && a[start] === b[start]) start++;
    var ea = a.length - 1;
    var eb = b.length - 1;
    while (ea >= start && eb >= start && a[ea] === b[eb]) { ea--; eb--; }

    var ops = [];
    for (var i = 0; i < start; i++) ops.push({ t: '=', a: i, b: i });

    var midA = a.slice(start, ea + 1);
    var midB = b.slice(start, eb + 1);

    var LIMIT = 12000; // 超大文件直接放弃精细比对，按整块替换处理
    var mid;
    var tooBig = midA.length + midB.length > LIMIT;
    mid = tooBig ? null : myers(midA, midB);
    if (!mid) {
      // 编辑距离超过上限或文件过大：退化为"整块替换"，结果依然正确，只是不够精细
      mid = [];
      midA.forEach(function (_, i) { mid.push({ t: '-', a: i, b: 0 }); });
      midB.forEach(function (_, i) { mid.push({ t: '+', a: 0, b: i }); });
    }
    for (var j = 0; j < mid.length; j++) {
      ops.push({ t: mid[j].t, a: mid[j].a + start, b: mid[j].b + start });
    }

    var ai = ea + 1;
    var bi = eb + 1;
    while (ai < a.length && bi < b.length) {
      ops.push({ t: '=', a: ai, b: bi });
      ai++; bi++;
    }
    return ops;
  }

  /**
   * 把 ops 排成"左右等高的行"，同时记录每个变更块在两侧的起止行。
   * 折叠：连续相同的行超过 threshold 时，只留头尾各 keep 行，中间用 gap 行代替。
   */
  function buildRows(ops, options) {
    var opt = options || {};
    var threshold = opt.threshold == null ? 15 : opt.threshold;
    var keep = opt.keep == null ? 3 : opt.keep;
    var expanded = opt.expanded || null; // Set<number>，键为等值段起点的 a 索引

    var rows = [];
    var blocks = [];
    var i = 0;

    while (i < ops.length) {
      var op = ops[i];

      if (op.t === '=') {
        var runStart = i;
        while (i < ops.length && ops[i].t === '=') i++;
        var run = ops.slice(runStart, i);
        var key = run[0].a;
        var canCollapse = run.length > threshold && !(expanded && expanded.has(key));
        if (canCollapse) {
          for (var h = 0; h < keep; h++) {
            rows.push({ l: run[h].a, r: run[h].b, kind: 'eq' });
          }
          rows.push({ l: null, r: null, kind: 'gap', gap: run.length - keep * 2, key: key });
          for (var t = run.length - keep; t < run.length; t++) {
            rows.push({ l: run[t].a, r: run[t].b, kind: 'eq' });
          }
        } else {
          for (var q = 0; q < run.length; q++) {
            rows.push({ l: run[q].a, r: run[q].b, kind: 'eq' });
          }
        }
        continue;
      }

      // 一个变更块：连续的 -/+ 
      var lefts = [];
      var rights = [];
      while (i < ops.length && ops[i].t !== '=') {
        if (ops[i].t === '-') lefts.push(ops[i].a);
        else rights.push(ops[i].b);
        i++;
      }
      var kind = lefts.length && rights.length ? 'mod' : (lefts.length ? 'del' : 'add');
      var top = rows.length;
      var height = Math.max(lefts.length, rights.length);
      for (var j = 0; j < height; j++) {
        rows.push({
          l: j < lefts.length ? lefts[j] : null,
          r: j < rights.length ? rights[j] : null,
          kind: kind
        });
      }
      blocks.push({ top: top, bottom: rows.length - 1, kind: kind });
    }

    return { rows: rows, blocks: blocks };
  }

  function splitLines(text) {
    if (!text) return [];
    return String(text).replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  }

  var api = { diff: diff, buildRows: buildRows, splitLines: splitLines, myers: myers };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.SplitDiffCore = api;
})(typeof window !== 'undefined' ? window : globalThis);