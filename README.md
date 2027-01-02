<p align="center">
  <img src="https://raw.githubusercontent.com/tingfeng347/dsh-vscode-workbench/main/assets/branding/dsh-official-style-v3/dsh-workbench.gif" width="220" alt="DSH VS Code Workbench Logo">
</p>

<p align="center">中文 · <a href="README.en.md">English</a></p>

<p align="center"><strong>DSH VS Code Workbench</strong><br>
  DeepSeek Harness 里的 VS Code 风格工作台，集成编辑、搜索、Git、SSH 远程开发、终端、文档与网页预览。</p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-vscode-workbench"><img src="https://raw.githubusercontent.com/tingfeng347/dsh-vscode-workbench/main/assets/badges/npm-version.svg?v=2f6e6a29bc5b" alt="npm 版本"></a>
  <a href="https://www.npmjs.com/package/dsh-vscode-workbench"><img src="https://raw.githubusercontent.com/tingfeng347/dsh-vscode-workbench/main/assets/badges/npm-monthly-downloads.svg?v=3db018eef2de" alt="npm 月下载量"></a>
  <a href="https://www.npmjs.com/package/dsh-vscode-workbench"><img src="https://raw.githubusercontent.com/tingfeng347/dsh-vscode-workbench/main/assets/badges/npm-total-downloads.svg?v=0b31edd78408" alt="npm 总下载量"></a>
  <a href="https://github.com/tingfeng347/dsh-vscode-workbench/stargazers"><img src="https://raw.githubusercontent.com/tingfeng347/dsh-vscode-workbench/main/assets/badges/github-stars.svg?v=38934c1d02f4" alt="GitHub Stars"></a>
  <a href="https://github.com/tingfeng347/dsh-vscode-workbench/commits/main"><img src="https://raw.githubusercontent.com/tingfeng347/dsh-vscode-workbench/main/assets/badges/last-commit.svg?v=b46738aa2923" alt="最近提交"></a>
  <a href="https://github.com/tingfeng347/dsh-vscode-workbench/blob/main/LICENSE"><img src="https://raw.githubusercontent.com/tingfeng347/dsh-vscode-workbench/main/assets/badges/license.svg?v=01e60fcc216c" alt="MIT 许可证"></a>
  <br>
  <a href="https://awesome-dsh-plugin.com/p/tingfeng347/dsh-vscode-workbench/"><img src="https://awesome-dsh-plugin.com/badge.svg" alt="awesome · DSH plugin"></a>
  <a href="https://dshpluginhub.ai/plugins/dsh-vscode-workbench"><img src="https://dshpluginhub.ai/badges/plugins/dsh-vscode-workbench.svg" alt="DSH Plugin Hub 已收录"></a>
  <a href="https://dshmarket.com/p/tingfeng347/dsh-vscode-workbench/"><img src="https://img.shields.io/badge/dsh--market-已收录-5b7cfa?style=flat" alt="dsh-market 已收录"></a>
  <a href="https://dshmk.com/plugins/1343926987"><img src="https://img.shields.io/badge/DSH%20插件市场-已收录-0ea5e9?style=flat" alt="DSH 插件市场已收录"></a>
  <a href="https://dsh-ai.org/p/tingfeng347/dsh-vscode-workbench"><img src="https://img.shields.io/badge/dsh--ai.org-已收录-8b5cf6?style=flat" alt="dsh-ai.org 已收录"></a>
  <a href="https://duink.com/plugins/1343926987/"><img src="https://img.shields.io/badge/DSH%20Universe-已收录-14b8a6?style=flat" alt="DSH Universe 已收录"></a>
  <a href="https://deepseekplugin.org/plugins/tingfeng347-dsh-vscode-workbench"><img src="https://img.shields.io/badge/DeepseekPlugin-已收录-2563eb?style=flat" alt="DeepseekPlugin 已收录"></a>
</p>

## 安装

建议安装 npm 上的 DeepSeek Harness `latest`。插件要求 Harness `>=0.2.1-rc.1`。

```bash
npm i -g @deepseek-ai/dsh@latest
dsh plugin --profile web add dsh-vscode-workbench
```

Harness `0.3.0-rc.4`、`0.3.0-rc.5` 和 `0.4.0-alpha.1` 通过 CLI 首次安装时会自动启用工作台，启动或重启 `dsh web` 即可。通过插件页或市场安装后，如果出现「立即启用」，点击它，再从 DSH 侧栏打开「VS Code 工作台」。官方终端和内置浏览器随插件启用。升级旧版或遇到 Harness 版本不兼容，见[安装与升级](https://github.com/tingfeng347/dsh-vscode-workbench/blob/main/docs/INSTALL.md)。

## 功能概览

| 功能 | 可以做什么 |
| --- | --- |
| 文件与编辑 | 新建、重命名、移动、删除和拖放文件，支持批量选择、分屏和 Monaco 编辑，并按工作区恢复布局。保存时校验版本并原子写入。 |
| 工作区搜索与替换 | 支持区分大小写、全字匹配、正则、包含或排除路径，并可预览后替换单处、单个文件或全部结果。 |
| Git 源代码管理 | 自动发现工作区中的根仓库、嵌套仓库和 Git 工作树，并分别管理更改、提交、修改上次提交、推送和同步。可在目录树和文件列表之间切换；有多个仓库时从「图表」选择历史，首次加载 50 条并在滚动接近底部时继续加载，分隔线可拖动或双击复位，提交后自动刷新。可关闭当前仓库或其他仓库，关闭状态按工作区保存并可重新打开。本地已跟踪的文本文件可在差异页预览并逐块暂存或取消暂存。暂存文件可与 `HEAD` 比较，差异默认使用 IDEA / PyCharm 并排样式，也可切换为 VS Code 内联样式，还能把变更行作为引用加入 DSH 对话。 |
| 语言智能与调试 | 按语言安装和重启语言服务，使用补全、定义、引用、修复、格式化与问题面板。调试面板支持断点、单步、调用栈和变量。 |
| AI 辅助 | 提供关闭、手动和自动三种代码补全模式。可审阅全部或最新 AI 改动，逐块、按文件或批量处理，并自动跟随新改动。 |
| SSH 远程开发 | 通过 `~/.ssh/config` 别名或手动填写主机，使用 OpenSSH、ssh-agent、私钥或密码连接。支持远程文件编辑、下载、拖放上传、搜索替换、Git 和终端。对话输入框下方的「选择 SSH」可切换已连接的工作区，支持远程文件和行号引用。 |
| 文档与网页 | 在标签页预览 Markdown、图片、PDF、Excel、Word 和 PowerPoint，并用内置或系统浏览器打开网页与本地 HTML。 |
| 终端与 DSH 对话 | 使用官方 Harness 终端的多会话、重命名和分屏。从资源管理器、编辑器、终端或「问题」面板向对话草稿添加内容，也可以打开对话中的生成文件链接。 |
| 对话与布局 | 工作台对话栏与 DSH 侧栏对话可独立打开，也可把会话作为编辑器标签。资源管理器中多选文件后可一次加入当前草稿；终端文件位置支持 `Ctrl/⌘` 点击，选中输出可「拿这段报错问 DSH」，Problems 中的诊断也能直接问 DSH。会话、文件标签和资源管理器条目可拖到编辑器的上、下、左、右边缘进行半屏或四分之一屏分组，拖到中央可移入当前编辑器组；有文件时对话为编辑区保留四分之一空间，无文件时可填满空编辑区。官方浏览器和启动页继续显示在右侧栏，空编辑组可打开工作区或关闭。 |
| 工作区与窗口 | 管理 Workspace 和 Session，调整活动栏、侧栏、对话栏、终端布局以及主题和字号。浮动窗口支持拖动、缩放、全屏，并记住位置与尺寸。 |

## 演示

<p align="center">
  <img src="assets/screenshots/workbench-light.png" width="800" alt="资源管理器、Markdown 预览、终端与 DSH 对话">
  <br><em>资源管理器、Markdown 预览、终端与 DSH 对话</em>
</p>

<p align="center">
  <img src="assets/screenshots/references-light.png" width="800" alt="编辑器内查找引用与 Peek 结果">
  <br><em>编辑器内查找引用与 Peek 结果</em>
</p>

<p align="center">
  <img src="assets/screenshots/ssh-remote-light.png" width="800" alt="SSH 远程开发：远程资源管理器、SSH 终端与 DSH 对话">
  <br><em>SSH 远程开发：远程资源管理器、SSH 终端与 DSH 对话</em>
</p>

<p align="center">
  <img src="assets/screenshots/native-sidebar-light.png" width="800" alt="工作台与 DSH 原生右侧栏">
  <br><em>工作台与 DSH 原生右侧栏</em>
</p>

<p align="center">
  <img src="assets/screenshots/git-diff-side-by-side-light.png" width="800" alt="IDEA / PyCharm 并排差异，带改动连线、折叠和差异导航">
  <br><em>IDEA / PyCharm 并排差异，带改动连线、折叠和差异导航</em>
</p>

<p align="center">
  <img src="assets/screenshots/settings-light.png" width="800" alt="DSH 内的工作台设置，包括主题、编辑器字号、窗口和布局">
  <br><em>DSH 内的工作台设置，包括主题、编辑器字号、窗口和布局</em>
</p>

<p align="center">
  <img src="assets/screenshots/workspace-switcher-light.png" width="800" alt="打开工作区、切换会话与新建工作区">
  <br><em>打开工作区、切换会话与新建工作区</em>
</p>

## 快捷键

| 快捷键 | 操作 |
| --- | --- |
| `Ctrl+Shift+E` | 打开资源管理器 |
| `Ctrl+Shift+F` / `⌘⇧F` | 打开工作区搜索 |
| `Ctrl+Shift+H` / `⌘⇧H` | 展开工作区替换，可按匹配项、文件或全部结果替换 |
| `Ctrl+Shift+G` | 打开源代码管理 |
| `Ctrl/⌘+点击` | 在资源管理器中切换单个项目的选中状态 |
| `Shift+点击` | 连续选择从锚点到当前项目的可见条目 |
| `Ctrl/⌘+A` | 选择资源管理器当前可见的全部项目 |
| `Shift+↑/↓` | 按可见顺序扩展或收缩连续选择 |
| `Ctrl/⌘+C` | 复制选中项目的相对路径，每行一个 |
| `Delete` / `Backspace` | 删除资源管理器中的选中项目 |
| `Esc` | 清空资源管理器多选或关闭删除确认 |
| `Ctrl+S` / `⌘S` | 保存当前文件 |
| `Ctrl+Alt+B` | 显示或隐藏 DSH 对话栏 |
| `` Ctrl+` `` | 显示或隐藏终端 |
| `` Ctrl+Shift+` `` | 新建终端 |
| `Ctrl+T` / `⌘T` | 打开官方浏览器 |
| `Ctrl/⌘+Alt+K` | 将资源管理器中的选中项、当前文件或选中的代码添加到 DSH 对话草稿 |
| `Alt/Option+\` | 手动触发 AI 代码补全（启用后） |
| `Tab` / `Esc` | 接受或隐藏 AI 行内建议 |
| `Ctrl/⌘+Enter` | 从提交消息框提交 |
| `F11` / `Ctrl+Command+F` | 浮动窗口进入或退出全屏（后者用于 macOS） |

## 安全

所有插件接口要求 Harness 登录认证。Host 只接受当前 DSH 会话工作目录内的相对路径，并阻止目录穿越与符号链接越界。保存使用版本校验与原子替换；Git 与 ripgrep 使用参数数组启动，不拼接 Shell 命令。SSH 使用本机 OpenSSH，可将密码保存在系统凭据存储中。Linux 上的密码保存依赖 Secret Service。远程文件操作会通过 `realpath` 校验路径位于工作区内。对话中的远程命令从该工作区启动，以 SSH 用户权限运行。终端使用 Harness 官方控制器、连接认证和执行环境，在 Session 当前工作目录启动；凭据环境变量过滤由官方 subprocess provider 负责。

## 开发

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

需要 Node.js `^22.19 || >=24`、pnpm 11.7 和系统 Git。工作台不再单独安装终端原生模块。

## 文档

- [架构说明](https://github.com/tingfeng347/dsh-vscode-workbench/blob/main/docs/ARCHITECTURE.md)：扩展点、宿主服务、兼容范围与源码布局。
- [安装与升级](https://github.com/tingfeng347/dsh-vscode-workbench/blob/main/docs/INSTALL.md)：CLI 与插件市场安装、终端依赖、旧版升级和排错。
- [官方终端与浏览器](https://github.com/tingfeng347/dsh-vscode-workbench/blob/main/docs/features/native-tools.md) · [数据保护与恢复](https://github.com/tingfeng347/dsh-vscode-workbench/blob/main/docs/features/reliability.md)
- [资源管理器多选](https://github.com/tingfeng347/dsh-vscode-workbench/blob/main/docs/features/explorer-multiselect.md) · [Monaco 中文补全](https://github.com/tingfeng347/dsh-vscode-workbench/blob/main/docs/features/localization.md) · [AI 改动审阅](https://github.com/tingfeng347/dsh-vscode-workbench/blob/main/docs/features/ai-review.md)
- [版本记录](https://github.com/tingfeng347/dsh-vscode-workbench/blob/main/docs/CHANGELOG.md)：0.1.11 起的版本变化。
- [发布检查](https://github.com/tingfeng347/dsh-vscode-workbench/blob/main/docs/maintenance/release-checklist.md)：发布前的验证与打包步骤。

## 许可证

[MIT](LICENSE)
