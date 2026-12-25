# 安装与升级

插件需要 DeepSeek Harness `0.2.1-rc.1` 或更高版本。安装时建议使用 npm 的 `latest`。开发和 CI 的验证版本记录在 `package.json` 和 `pnpm-lock.yaml` 中。架构接入与当前兼容范围见[架构说明](ARCHITECTURE.md)。

## 安装

```bash
npm i -g @deepseek-ai/dsh@latest
```

```bash
dsh plugin --profile web add dsh-vscode-workbench
```

Harness `0.3.0-rc.4`、`0.3.0-rc.5` 和 `0.4.0-alpha.1` 要求 Node.js `^24.22.3 || >=26.13.1`。通过 CLI 首次安装时，Harness 会自动启用工作台，启动或重启 `dsh web` 即可。通过插件页或市场安装后，如果出现「立即启用」，点击它，再从侧栏打开「VS Code 工作台」。

如果看不到工作台入口，在插件页检查是否已启用。旧版 Harness 用户也可以检查 `~/.dsh/profiles/web/package.json`，保留已有配置，在 `dsh.profile.bundles` 中补上缺失的 `dsh-vscode-workbench` 并重启。

```json
{
  "dsh": {
    "profile": {
      "bundles": [
        "@deepseek-ai/dsh-base",
        "@deepseek-ai/dsh-web-app",
        "dsh-vscode-workbench"
      ]
    }
  }
}
```

## 首次安装终端支持

终端直接复用 Harness 官方控制器；工作台保留现有底部布局、多终端、重命名和分屏，不再依赖单独的 `node-pty` 安装或构建许可。普通浏览器由插件补丁启用，无需另装侧栏插件。Agent 浏览器不在此功能范围内。

旧版工作台的终端进程无法迁移到官方控制器，更新后需要新建终端。

刚发布不足 24 小时的版本可能受 pnpm 的安全等待期影响，不指定版本时可能装到旧版。可以等待后重试，或在 DSH 提供「立即更新」时选择它。需要安装指定版本时，请使用对应 [Release](https://github.com/tingfeng347/dsh-vscode-workbench/releases) 中带版本号的命令。

## 从旧版升级

运行中的插件管理器启用 HMR 时，不允许覆盖安装同名包。先在插件管理器中移除旧版，再安装新版；CLI 可使用：

```bash
dsh plugin --profile web remove dsh-vscode-workbench
dsh plugin --profile web add dsh-vscode-workbench
```

完成后重新打开工作台，必要时重启 `dsh web` 并刷新页面。

## 安装失败：Harness 版本不兼容

如果安装只以这一行结束，说明 DSH 在安装前就拒绝了插件，pnpm 没有执行、也没有任何文件被写入：

```
dsh: plugin command failed; diagnostics: ~/.dsh/profiles/<profile>/.plugin-manager/logs/operation-*/pnpm.log
```

原因是 Harness 的兼容性预检：优先用插件的 `engines.dsh` 比对当前 Harness 版本；未声明时，检查所有 `@deepseek-ai/dsh*` peerDependencies。预发布版本也参与匹配，不满足就中止安装。诊断日志里能看到真正的结论：

```
dsh: installation rejected: Plugin dsh-vscode-workbench@<插件版本> is incompatible with dsh <Harness 版本>: peerDependencies {...}
dsh: nothing was installed.
```

插件市场把这类失败归入通用的 `plugin-side install failure`，所以自动提交的 Issue 里不会带上上面这行，正文只剩 `pnpm.log` 的路径。

当前版本的兼容范围与验证基线见[架构说明](ARCHITECTURE.md#harness-兼容性)。历史版本兼容信息请查看[版本记录](CHANGELOG.md)。版本闸门只能检查声明的依赖，跳过闸门不会为旧版 Harness 补上缺失的宿主服务。
