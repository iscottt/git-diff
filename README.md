# Git Split Diff

JetBrains 风格的 Git 提交对比：**SCM 侧边栏里的提交图 + 左侧改动文件 + 右侧带连接带的双栏 diff**。

VS Code / Cursor 原生 diff 只有两栏，但没有"改动块之间的连接带"，也很难在一屏里同时看到提交列表和差异。这个扩展补的就是这块。

预览图：`preview/preview.png`（双栏面板）、`preview/graph.png`（提交图），分别由 `preview/preview.html` / `preview/graph.html` 生成，改样式后可重新截图。

## 功能

- **SCM 侧边栏「Git Diff」视图**：提交图（分支泳道 + 合并曲线 + 分支/标签徽标），点任意一条提交直接打开双栏面板并定位到该提交
- 提交来源：在 SCM 的「Git Diff」提交图里点某次提交即可打开面板（面板不再重复放一份提交列表）
- 中间改动文件列表：M / A / D / R 状态、增删行数
- 右侧双栏 diff：
  - 改动块用 SVG 连接带跨两栏串起来，新增绿、删除红、修改蓝，块首带强调竖线；两侧行数不等时走 S 形曲线过渡
  - **语法高亮**：js/ts/jsx/tsx/vue/html/css/scss/json/py/go/java/sh/yaml，配色对齐 JetBrains Darcula（亮色主题自动切换为 IntelliJ Light 配色）
  - 行号两侧独立编号，未变更区域自动折叠（点一下展开）
  - 行距 17px、字号 12px，密度接近 JetBrains 的 diff 视图
  - 连接带跟随滚动：滚动时按帧重绘、贴合视口，改动块滚到上下边界会被整齐切断（和 JetBrains 一致）
- 「复制 ID」：面板右上角复制当前查看提交的短 hash；提交图里把鼠标悬停在某条提交上，行尾会浮出一个复制图标，点了只复制短 hash、不打开面板
- 面板常驻：切换文件不会重新打开，保留滚动位置

## 安装

### 方式一：装 .vsix（推荐）

```bash
# Cursor
/Applications/Cursor.app/Contents/MacOS/Cursor --install-extension git-split-diff-0.2.0.vsix
# VS Code
code --install-extension git-split-diff-0.2.0.vsix
```

装完重启编辑器（或 `Cmd+Shift+P` → `Developer: Reload Window`），源码管理侧边栏会多出一个「Git Diff」视图；也可以命令面板执行 `Git Split Diff: 打开双栏提交对比`。

### 方式二：源码调试

```bash
cd git-split-diff
code .        # 或 cursor .
```

按 `F5` 启动 Extension Development Host，在新窗口里执行上面的命令。

## 使用

两种入口，都指向同一块双栏面板：

1. **提交图**：源码管理侧边栏 →「Git Diff」→ 点某条提交，直接打开对比面板并选中它
2. **命令**：在任意 Git 仓库里打开一个文件（扩展从当前文件推断仓库根目录）→ `Cmd/Ctrl + Shift + P` → `Git Split Diff: 打开双栏提交对比`

面板里：左侧点提交 → 中间点文件 → 右侧看差异。提交图会在切分支 / 新提交后自动刷新，也可以点视图标题栏的刷新按钮。

建议给命令绑个快捷键（`keybindings.json`）：

```json
{
  "key": "cmd+shift+g",
  "command": "gitSplitDiff.open"
}
```

## 实现要点

| 文件 | 作用 |
| --- | --- |
| `extension.js` | 扩展宿主：跑 `git log` / `git show --numstat` / `git show <ref>:<path>`，把文本发给 webview；同时注册 SCM 侧边栏的提交图视图 |
| `graph.js` | 提交图数据：`git log --topo-order --parents` 取父子关系、`git for-each-ref` 取分支/标签；`layoutGraph` 做泳道分配（贪心占位 + 撤道复用） |
| `media/graphview.js` | 提交图渲染：一条总的 SVG 画泳道线与贝塞尔合并曲线，行文本叠加在上层 |
| `media/graph.css` | 提交图样式，泳道 8 色配色随亮/暗主题微调 |
| `media/diff.js` | 行级 diff：Myers 算法 + 公共前后缀裁剪 + 编辑距离上限保护；同时产出"左右等高行"和"变更块"结构 |
| `media/main.js` | webview 渲染：两栏布局、行 DOM、SVG 连接带路径计算 |
| `media/highlight.js` | 无依赖的轻量语法高亮：按语言扫描 → 逐行输出带 class 的 HTML，行边界自动收口 |
| `media/style.css` | 全部走 `--vscode-*` 主题变量，跟随编辑器亮/暗主题 |
| `preview/preview.html` | 纯静态预览页，用 mock 数据验证视觉，改样式时不用反复重载扩展 |
| `test/diff.test.js` | diff 正确性单测（覆盖率、最优性、性能、退化路径） |
| `test/highlight.test.js` | 高亮单测（行数守恒、转义安全、token 命中） |
| `test/git.test.js` | 真实仓库端到端测试（改动状态、重命名、二进制、根提交） |
| `test/graph.test.js` | 泳道算法单测（线性、合并、撤道复用、封顶、窗口截断）+ 真实仓库含合并提交的取数 |

连接带的画法：每个变更块在两侧各算出一个"有内容的行区间"，把 8 个顶点连成一条路径；两侧区间不等高时，中间这段用三次贝塞尔画成缓入缓出的 S 形过渡（过渡带 56px，比栏间缝略宽，会压到两侧的行号区），四角按块高收敛成 7px 圆角——就是 JetBrains 那种"块与块之间被平滑拉过去"的观感。

跑测试：

```bash
npm test
```

## 已知限制

- 合并提交按第一父提交对比，可能出现"无改动文件"的情况
- 单个文件超过 3MB 或二进制文件会跳过对比
- 超长行不换行（超出部分省略），暂时没有横向滚动
- 语法高亮是自研正则/状态机实现，不是 VS Code 的 TextMate 语法：模板字符串里的 `${}`、正则字面量等边缘结构按字符串整体着色
- 暂未支持行内字符级（word-level）差异高亮
- 暂不支持"任选两个提交对比"和按行内字符级高亮

泳道的分配规则：`slots[i]` 记录"这条道接下来要连到哪个提交"；走到某个提交时它继承第一父提交，其余父提交各占一条空闲道，两条道指向同一个提交时只保留号小的那条（另一条在此断线）。所以分支结束后泳道会被回收，图不会越走越宽；超过 8 条时压到最后一列。

## 后续可以加

- 顶部选择器支持任选两个 ref 对比（branch / tag / commit）
- 行内字符级 diff
- 提交图上按分支筛选 / 只看当前分支
- 与 SCM 提交右键菜单打通（`gitSplitDiff.openWithCommit` 已支持带 sha 调用）
- 大文件虚拟滚动

## License

MIT