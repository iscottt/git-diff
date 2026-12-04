const vscode = require('vscode');
const path = require('path');
const { resolveRepoRoot, currentBranch, listCommits, listChangedFiles, readBlob, isBinary } = require('./git');
const { buildGraphData } = require('./graph');

const MAX_FILE_BYTES = 3 * 1024 * 1024;
let currentPanel = null;

/* --------------------------- SCM 侧边栏：提交图 --------------------------- */

function buildGraphHtml(webview, extensionUri) {
  const cssUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'graph.css'));
  const jsUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'graphview.js'));
  const csp = [
    "default-src 'none'",
    `style-src ${webview.cspSource}`,
    `script-src ${webview.cspSource}`,
    `img-src ${webview.cspSource} data:`
  ].join('; ');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="${csp}" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<link rel="stylesheet" href="${cssUri}" />
<title>Git Diff</title>
</head>
<body>
<div class="gv">
  <div class="gv-head">
    <button class="gv-copy" id="gvCopy" type="button" disabled title="复制选中提交的短 ID">复制 ID</button>
    <span class="gv-count" id="gvCount"></span>
  </div>
  <div class="gv-scroll">
    <div class="gv-empty" id="gvEmpty">正在读取提交图…</div>
    <div class="gv-wrap" id="gvWrap" hidden>
      <svg class="gv-edges" id="gvEdges" xmlns="http://www.w3.org/2000/svg"></svg>
      <div class="gv-rows" id="gvRows"></div>
    </div>
  </div>
</div>
<script src="${jsUri}"></script>
</body>
</html>`;
}

class GraphViewProvider {
  constructor(context) {
    this.context = context;
    this.view = null;
  }

  resolveWebviewView(view) {
    this.view = view;
    view.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, 'media')]
    };
    view.webview.html = buildGraphHtml(view.webview, this.context.extensionUri);

    view.webview.onDidReceiveMessage(async (msg) => {
      if (!msg || !msg.type) return;
      if (msg.type === 'ready') {
        await this.refresh();
        return;
      }
      if (msg.type === 'copy') {
        await vscode.env.clipboard.writeText(String(msg.text || ''));
        view.webview.postMessage({ type: 'copied', text: String(msg.text || '') });
        return;
      }
      if (msg.type === 'open') {
        const dir = pickStartDir();
        if (dir) await openPanel(this.context, dir, msg.sha);
        return;
      }
      if (msg.type === 'refresh') {
        await this.refresh();
      }
    });

    view.onDidChangeVisibility(() => {
      if (view.visible) this.refresh();
    });
  }

  async refresh() {
    if (!this.view) return;
    const dir = pickStartDir();
    if (!dir) {
      this.view.webview.postMessage({ type: 'error', message: '先用 Cursor 打开一个仓库文件夹。' });
      return;
    }
    try {
      const repo = await resolveRepoRoot(dir);
      const data = await buildGraphData(repo, 200);
      this.view.webview.postMessage({
        type: 'data',
        repo: path.basename(repo),
        head: data.head,
        commits: data.commits,
        layout: data.layout
      });
    } catch (e) {
      this.view.webview.postMessage({ type: 'error', message: String(e.message || e) });
    }
  }
}

/* --------------------------------- 面板 ---------------------------------- */

function buildHtml(webview, extensionUri) {
  const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'style.css'));
  const diffUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'diff.js'));
  const hlUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'highlight.js'));
  const mainUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'main.js'));
  const csp = [
    "default-src 'none'",
    `style-src ${webview.cspSource} 'unsafe-inline'`,
    `script-src ${webview.cspSource} 'unsafe-inline'`,
    `font-src ${webview.cspSource}`,
    `img-src ${webview.cspSource} data:`
  ].join('; ');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="${csp}" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<link rel="stylesheet" href="${styleUri}" />
<title>Git Split Diff</title>
</head>
<body>
<div class="app">
  <aside class="pane files">
    <header class="pane-head">
      <span class="pane-title">改动文件</span>
      <span class="pane-count" id="fileCount"></span>
    </header>
    <div class="file-list" id="fileList"></div>
  </aside>

  <main class="pane diff">
    <header class="diff-head">
      <div class="diff-title">
        <span class="file-path" id="fileName">选择一个文件查看差异</span>
        <span class="diff-stat" id="diffStat"></span>
      </div>
      <div class="diff-right">
        <div class="diff-meta" id="commitMeta"></div>
        <button class="copy-btn" id="copyBtn" type="button" disabled title="复制本次提交的短 ID">复制 ID</button>
      </div>
    </header>
    <div class="diff-body" id="diffBody">
      <div class="placeholder" id="placeholder">
        <div class="ph-title">Git Split Diff</div>
        <div class="ph-desc">左侧选择提交 → 中间选择文件 → 这里是双栏对比</div>
      </div>
      <div class="cols-head" id="colsHead" hidden>
        <div class="col-label" id="labelLeft"></div>
        <div class="col-label" id="labelRight"></div>
      </div>
      <div class="scroll" id="scroll" hidden>
        <div class="inner" id="inner">
          <svg class="ribbons" id="ribbons" xmlns="http://www.w3.org/2000/svg"></svg>
          <div class="rows" id="rows"></div>
        </div>
      </div>
    </div>
  </main>
</div>
<script src="${diffUri}"></script>
<script src="${hlUri}"></script>
<script src="${mainUri}"></script>
</body>
</html>`;
}

async function postInit(panel, repo, branch, selectSha) {
  const commits = await listCommits(repo, 200);
  panel.webview.postMessage({
    type: 'init',
    repo: path.basename(repo),
    branch: branch || '',
    commits,
    select: selectSha || ''
  });
}

async function openPanel(context, startDir, selectSha) {
  let repo;
  let branch = '';
  try {
    repo = await resolveRepoRoot(startDir);
    branch = await currentBranch(repo);
  } catch (e) {
    vscode.window.showErrorMessage(`Git Split Diff：当前目录不是 Git 仓库（${e.message}）`);
    return;
  }

  if (currentPanel) {
    currentPanel.reveal();
    await postInit(currentPanel, repo, branch, selectSha);
    return;
  }

  const panel = vscode.window.createWebviewPanel('gitSplitDiff', 'Git Split Diff', vscode.ViewColumn.Active, {
    enableScripts: true,
    retainContextWhenHidden: true,
    localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'media')]
  });
  currentPanel = panel;
  panel.webview.html = buildHtml(panel.webview, context.extensionUri);
  panel.onDidDispose(() => {
    currentPanel = null;
  });

  const cache = new Map(); // `${sha}:${path}` -> 文件内容缓存

  panel.webview.onDidReceiveMessage(async (msg) => {
    try {
      if (msg.type === 'ready') {
        await postInit(panel, repo, branch, selectSha);
        return;
      }

      if (msg.type === 'commit') {
        const files = await listChangedFiles(repo, msg.sha);
        panel.webview.postMessage({ type: 'files', sha: msg.sha, files });
        return;
      }

      if (msg.type === 'copy') {
        await vscode.env.clipboard.writeText(String(msg.text || ''));
        panel.webview.postMessage({ type: 'copied', text: String(msg.text || '') });
        return;
      }

      if (msg.type === 'file') {
        const key = `${msg.sha}:${msg.path}`;
        const cached = cache.get(key);
        if (cached) {
          panel.webview.postMessage({ type: 'content', sha: msg.sha, path: msg.path, ...cached });
          return;
        }

        const oldPath = msg.oldPath || msg.path;
        const leftBuf = await readBlob(repo, `${msg.sha}^`, oldPath);
        const rightBuf = await readBlob(repo, msg.sha, msg.path);

        if (isBinary(leftBuf) || isBinary(rightBuf)) {
          const payload = { left: '', right: '', binary: true };
          cache.set(key, payload);
          panel.webview.postMessage({ type: 'content', sha: msg.sha, path: msg.path, ...payload });
          return;
        }

        const tooBig =
          (leftBuf && leftBuf.length > MAX_FILE_BYTES) || (rightBuf && rightBuf.length > MAX_FILE_BYTES);

        const payload = {
          left: leftBuf ? leftBuf.toString('utf8') : '',
          right: rightBuf ? rightBuf.toString('utf8') : '',
          binary: false,
          tooBig
        };
        cache.set(key, payload);
        panel.webview.postMessage({ type: 'content', sha: msg.sha, path: msg.path, ...payload });
      }
    } catch (e) {
      panel.webview.postMessage({ type: 'error', message: String(e.message || e) });
    }
  });
}

/* ------------------------------ 起始目录 ------------------------------- */

function pickStartDir() {
  const editor = vscode.window.activeTextEditor;
  if (editor && editor.document.uri.scheme === 'file') {
    return path.dirname(editor.document.uri.fsPath);
  }
  const folders = vscode.workspace.workspaceFolders;
  if (folders && folders.length) {
    const preferred = folders.find((f) => f.uri.scheme === 'file');
    return (preferred || folders[0]).uri.fsPath;
  }
  return null;
}

/* ------------------------------- 激活入口 ------------------------------- */

function activate(context) {
  const open = async () => {
    const dir = pickStartDir();
    if (!dir) {
      vscode.window.showWarningMessage('Git Split Diff：请先打开一个文件夹，或打开 Git 仓库里的文件。');
      return;
    }
    await openPanel(context, dir);
  };

  const openWithCommit = async (sha) => {
    const dir = pickStartDir();
    if (!dir) {
      vscode.window.showWarningMessage('Git Split Diff：请先打开一个文件夹，或打开 Git 仓库里的文件。');
      return;
    }
    await openPanel(context, dir, typeof sha === 'string' ? sha : '');
  };

  const graph = new GraphViewProvider(context);

  context.subscriptions.push(
    vscode.commands.registerCommand('gitSplitDiff.open', open),
    vscode.commands.registerCommand('gitSplitDiff.openWithCommit', openWithCommit),
    vscode.commands.registerCommand('gitSplitDiff.refreshGraph', () => graph.refresh()),
    vscode.window.registerWebviewViewProvider('gitSplitDiff.graph', graph, {
      webviewOptions: { retainContextWhenHidden: true }
    })
  );

  // 切分支 / 提交后自动刷新提交图（只盯 HEAD 与 refs，开销很小）
  try {
    const watcher = vscode.workspace.createFileSystemWatcher('**/.git/{HEAD,refs/**,packed-refs}');
    const bump = () => {
      clearTimeout(activate._timer);
      activate._timer = setTimeout(() => graph.refresh(), 400);
    };
    watcher.onDidChange(bump);
    watcher.onDidCreate(bump);
    watcher.onDidDelete(bump);
    context.subscriptions.push(watcher);
  } catch (e) {
    /* 某些工作区不支持 watcher，忽略即可 */
  }
}

function deactivate() {
  currentPanel = null;
}

module.exports = { activate, deactivate };