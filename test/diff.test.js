/* 单测：验证 Myers 结果的正确性（覆盖性 + 等长最优性）  node test/diff.test.js */
const assert = require('assert');
const { diff, buildRows, splitLines } = require('../media/diff.js');

function lcsLength(a, b) {
  const dp = new Array(a.length + 1).fill(0).map(() => new Array(b.length + 1).fill(0));
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
    }
  }
  return dp[a.length][b.length];
}

function verify(a, b, ops) {
  let ai = 0, bi = 0, eq = 0;
  for (const op of ops) {
    if (op.t === '=') {
      assert.strictEqual(a[op.a], b[op.b], '相等的两行内容必须一致');
      assert.strictEqual(op.a, ai, '左索引应连续');
      assert.strictEqual(op.b, bi, '右索引应连续');
      ai++; bi++; eq++;
    } else if (op.t === '-') {
      assert.strictEqual(op.a, ai, '删除项左索引应连续');
      ai++;
    } else {
      assert.strictEqual(op.b, bi, '插入项右索引应连续');
      bi++;
    }
  }
  assert.strictEqual(ai, a.length, '左侧必须覆盖完整');
  assert.strictEqual(bi, b.length, '右侧必须覆盖完整');
  assert.strictEqual(eq, lcsLength(a, b), '等值行数必须等于 LCS 长度（最优编辑）');
}

// 1. 边界
verify([], [], diff([], []));
verify([], ['a', 'b'], diff([], ['a', 'b']));
verify(['a'], [], diff(['a'], []));
verify(['a'], ['a'], diff(['a'], ['a']));

// 2. 手写用例
verify(['a', 'b', 'c'], ['a', 'x', 'c'], diff(['a', 'b', 'c'], ['a', 'x', 'c']));
verify(['1', '2', '3', '4'], ['0', '1', '3', '4', '5'], diff(['1', '2', '3', '4'], ['0', '1', '3', '4', '5']));
verify('a b c d e f'.split(' '), 'a c b d e'.split(' '), diff('a b c d e f'.split(' '), 'a c b d e'.split(' ')));

// 3. 随机对拍 300 组
const alphabet = ['A', 'B', 'C', 'D', '}', 'const x = 1;', '</script>', '  ', ''];
for (let n = 0; n < 300; n++) {
  const la = Math.floor(Math.random() * 14);
  const lb = Math.floor(Math.random() * 14);
  const a = Array.from({ length: la }, () => alphabet[Math.floor(Math.random() * alphabet.length)]);
  const b = Array.from({ length: lb }, () => alphabet[Math.floor(Math.random() * alphabet.length)]);
  verify(a, b, diff(a, b));
}

// 4. 大文件性能（5000 行，少量改动）
const big1 = Array.from({ length: 5000 }, (_, i) => `line ${i} content`);
const big2 = big1.slice();
big2[2500] = 'changed here';
big2.splice(3000, 0, 'inserted line');
const t0 = Date.now();
const bigOps = diff(big1, big2);
const cost = Date.now() - t0;
verify(big1, big2, bigOps);
assert(cost < 1500, `5000 行应在 1.5s 内完成，实际 ${cost}ms`);

// 5. buildRows 结构
const ops = diff(['a', 'b', 'c', 'd'], ['a', 'x', 'y', 'd']);
const { rows, blocks } = buildRows(ops, { threshold: 100 });
assert.strictEqual(rows.length, 4, '四行对齐');
const mod = blocks[0];
assert.strictEqual(mod.kind, 'mod');
assert.strictEqual(rows[mod.top].l, 1);
assert.strictEqual(rows[mod.top].r, 1);

// 6. 折叠
const longA = Array.from({ length: 60 }, (_, i) => `L${i}`);
const longB = longA.slice();
longB[30] = 'CHANGED';
const r2 = buildRows(diff(longA, longB), { threshold: 10, keep: 2 });
assert(r2.rows.some((r) => r.kind === 'gap'), '长段等值行应被折叠');

// 7. 首尾空行不丢
verify(splitLines('\n\nfoo\n'), splitLines('foo\n\n'), diff(splitLines('\n\nfoo\n'), splitLines('foo\n\n')));

// 8. 退化路径：5000 行整体重写，必须不卡死、不丢行（不要求是最优编辑）
const rw1 = Array.from({ length: 5000 }, (_, i) => `old ${i}`);
const rw2 = Array.from({ length: 5000 }, (_, i) => `new ${i}`);
const tw = Date.now();
const rwOps = diff(rw1, rw2);
const rwCost = Date.now() - tw;
let ca = 0, cb = 0;
for (const op of rwOps) { if (op.t === '=') { ca++; cb++; } else if (op.t === '-') ca++; else cb++; }
assert.strictEqual(ca, 5000);
assert.strictEqual(cb, 5000);
assert(rwCost < 3000, `整体重写应在 3s 内完成，实际 ${rwCost}ms`);

console.log(`全部通过 ✅  大文件耗时 ${cost}ms，${bigOps.length} 条编辑操作；整体重写 ${rwCost}ms`);