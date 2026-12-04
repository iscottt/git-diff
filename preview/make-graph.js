/* 生成提交图预览页：造一段带反复合并的历史，跑真实泳道算法，把数据内联进 html */
const fs = require('fs');
const path = require('path');
const { layoutGraph } = require('../graph');

const AUTHORS = ['rosydawn', 'lin.zhenyu', 'chen.mo'];
const SUBJECTS = [
  "feat: 添加用户ID显示和复制功能，更新手机号校验规则",
  "Merge branch 'prn/workbench' into dev-y1",
  'refactor: 更新路由标题逻辑',
  'feat: 添加详情组件以展示应用范围信息，并复用弹窗',
  'refactor: 优化部门选择器逻辑，支持仅选择部门负责人',
  "Merge branch 'prn/customer' into dev-y1",
  'refactor: 移除不必要的 nextTick 调用并更新注释',
  'feat: 客户详情订单调整',
  'fix(订单): 退款金额精度丢失',
  'chore: 升级依赖并清理未使用组件'
];

const H = (name) => name.padEnd(40, '0');

function buildHistory() {
  const commits = [];
  const push = (hash, parents, subject, author, refs) =>
    commits.push({
      hash: H(hash),
      parents: (parents || []).map(H),
      subject,
      author: author || AUTHORS[commits.length % AUTHORS.length],
      date: '12-0' + (4 - (commits.length % 4)) + ' 1' + (commits.length % 9) + ':2' + (commits.length % 6),
      refs: refs || []
    });

  // 主干 m0..m5，每一段合并一条侧分支 s_k（tip → base → 上一个主干提交）
  const merges = 6;
  let prevMain = 'base';
  const plan = [];
  for (let k = 0; k < merges; k++) plan.push(k);

  // 先补齐最底层的主干提交
  const chain = [];
  let cursor = 'base';
  for (let k = 0; k < merges; k++) {
    const m = 'm' + k;
    chain.push({ hash: m, parents: [cursor, 's' + k + 'b'] });
    cursor = m;
  }

  // 倒序输出：新提交在前，父提交在后
  let idx = 0;
  for (let k = merges - 1; k >= 0; k--) {
    const node = chain[k];
    push(
      node.hash,
      node.parents,
      k === merges - 1
        ? "Merge branch 'prn/customer' into dev-y1"
        : SUBJECTS[(idx + 1) % SUBJECTS.length],
      null,
      k === merges - 1
        ? [
            { name: 'dev-y1', kind: 'head' },
            { name: 'origin/dev-y1', kind: 'remote' }
          ]
        : []
    );
    idx++;

    // 侧分支两个提交：tip → base，base 的父是低一级的主干
    push('s' + k + 'b', ['s' + k + 'a'], SUBJECTS[idx % SUBJECTS.length]);
    idx++;
    push('s' + k + 'a', [chain[k].parents[0]], SUBJECTS[(idx + 1) % SUBJECTS.length], 'rosydawn');
    idx++;
  }

  push('base', [], 'chore: 初始化项目结构', 'rosydawn', [{ name: 'v0.9.0', kind: 'tag' }]);
  return commits;
}

const commits = buildHistory();
const layout = layoutGraph(commits);
const data = { type: 'data', repo: 'promo-cashier', head: 'dev-y1', commits, layout };

const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<title>提交图预览</title>
<link rel="stylesheet" href="../media/graph.css" />
<style>
  html, body { background: #1b1c1e; }
  :root {
    /* 预览时模拟 VS Code Dark Modern 的主题变量 */
    --vscode-editor-background: #1f1f1f;
    --vscode-editor-foreground: #cccccc;
    --vscode-sideBar-background: #181818;
    --vscode-panel-border: #2b2b2b;
    --vscode-list-hoverBackground: #2a2d2e;
    --vscode-list-activeSelectionBackground: #2e436e;
    --vscode-list-activeSelectionForeground: #ffffff;
    --vscode-descriptionForeground: #9d9d9d;
    --vscode-badge-background: #616161;
    --vscode-badge-foreground: #f8f8f8;
    --vscode-textLink-foreground: #4daafc;
    --vscode-toolbar-hoverBackground: rgba(90, 93, 94, 0.31);
    --vscode-charts-green: #89d185;
    --vscode-focusBorder: #0078d4;
    --vscode-editor-font-family: 'OpenMono', ui-monospace, monospace;
    --vscode-font-family: -apple-system, 'PingFang SC', sans-serif;
  }
  .stage { width: 360px; height: 760px; background: var(--vscode-sideBar-background, #1f1f1f); display: flex; }
  .stage .gv { flex: 1; }
</style>
</head>
<body class="vscode-dark">
<div class="stage">
  <div class="gv">
    <div class="gv-scroll">
      <div class="gv-empty" id="gvEmpty">正在读取提交图…</div>
      <div class="gv-wrap" id="gvWrap" hidden>
        <svg class="gv-edges" id="gvEdges" xmlns="http://www.w3.org/2000/svg"></svg>
        <div class="gv-rows" id="gvRows"></div>
      </div>
    </div>
  </div>
</div>
<script src="../media/graphview.js"></script>
<script>
  var DATA = ${JSON.stringify(data)};
  document.addEventListener('DOMContentLoaded', function () {
    window.postMessage(DATA, '*');
    // 预览里顺手标一个选中态
    setTimeout(function () {
      var first = document.querySelector('.gv-row');
      if (first) first.classList.add('active');
    }, 60);
  });
</script>
</body>
</html>`;

const out = path.join(__dirname, 'graph.html');
fs.writeFileSync(out, html);
console.log('已生成 ' + out + '（' + commits.length + ' 个提交，' + layout.laneCount + ' 条泳道）');