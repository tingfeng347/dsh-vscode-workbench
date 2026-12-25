# Installation

The plugin requires DeepSeek Harness `0.2.1-rc.1` or newer. Install the npm `latest` version. The development and CI versions are pinned in `package.json` and `pnpm-lock.yaml`. Architecture and the current compatibility range are in [Architecture](ARCHITECTURE.en.md).

## Install

```bash
npm i -g @deepseek-ai/dsh@latest
dsh plugin --profile web add dsh-vscode-workbench
```

Harness `0.3.0-rc.4`, `0.3.0-rc.5` and `0.4.0-alpha.1` require Node.js `^24.22.3 || >=26.13.1`. The CLI enables the workbench on first install. Start or restart `dsh web`. If the Plugins page or marketplace offers **Enable now** after installation, click it. Open VS Code Workbench from the sidebar.

If the entry is missing, check that the plugin is enabled on the Plugins page. On older versions of Harness, check `~/.dsh/profiles/web/package.json`. Add `dsh-vscode-workbench` to `dsh.profile.bundles` if missing, keeping the other entries, then restart.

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

## Terminal support on first install

Terminals reuse the official Harness controller while retaining the bottom layout, session list, rename and split controls. No separate `node-pty` installation or build approval is needed. The plugin patch enables the bundled Browser; no sidebar plugin is required. Agent Browser is outside this feature.

Old workbench terminal processes cannot migrate to the official controller. Create new terminals after updating.

During pnpm's 24-hour waiting period, an unversioned install may select an older release. Retry later or use DSH's **Update now** action when available. To install a specific version, use the versioned command on its [release page](https://github.com/tingfeng347/dsh-vscode-workbench/releases).

## Upgrading

With HMR active, the running plugin manager rejects installing over an existing package. Remove the old plugin first:

```bash
dsh plugin --profile web remove dsh-vscode-workbench
dsh plugin --profile web add dsh-vscode-workbench
```

Reopen the workbench afterwards; restart `dsh web` and refresh the page if needed.

## Install fails: incompatible Harness

If the install ends with only this line, Harness refused the plugin before installing anything — pnpm never ran and no file was written:

```
dsh: plugin command failed; diagnostics: ~/.dsh/profiles/<profile>/.plugin-manager/logs/operation-*/pnpm.log
```

Harness runs a compatibility preflight first: `engines.dsh` takes precedence; when absent, every `@deepseek-ai/dsh*` peerDependency must match the running Harness version, including prereleases. The diagnostic log holds the verdict:

```
dsh: installation rejected: Plugin dsh-vscode-workbench@<plugin version> is incompatible with dsh <Harness version>: peerDependencies {...}
dsh: nothing was installed.
```

The marketplace files this under the generic `plugin-side install failure`, so the auto-submitted issue keeps only the `pnpm.log` path.

Update Harness to `0.2.1-rc.1` or newer before installing the plugin:

```bash
npm i -g @deepseek-ai/dsh@latest
```

`dsh plugin allow-version` only bypasses the version gate; it does not supply missing host services, so the plugin still fails to load on `0.2.0-rc.2`.
