/**
 * The host half of on-demand watching.
 *
 * Kept out of the socket handler so the behaviour that actually matters — "collapsing a directory
 * releases every handle under it" — can be proven against real chokidar in a test instead of being
 * asserted through chokidar-internal bookkeeping.
 */
import { lstatSync, realpathSync } from 'node:fs'
import { basename, dirname, join, sep } from 'node:path'
import chokidar from 'chokidar'
import { applyManifest, escapesWorkspace, type WatchBackend, type WatchManifest, type WatchRules } from '../../shared/workspace-watch.ts'

export interface WorkspaceWatcherOptions {
  /** The session workspace, already resolved by the caller. */
  workspace: string
  /** Exclusion rule from the workspace's .gitignore plus the built-in trees. */
  ignored: (absolute: string) => boolean
  /** Called with a workspace-relative path (forward slashes) when something changes. */
  onChange: (relativePath: string) => void
}

export interface WorkspaceWatcher {
  /** Resolves once every watched path is actually armed, so a later re-read cannot miss a write. */
  apply(manifest: WatchManifest): Promise<ReturnType<typeof applyManifest>>
  /** Paths currently watched, relative, for assertions and diagnostics. */
  watching(): string[]
  close(): Promise<void>
}

const WAIT = { stabilityThreshold: 100, pollInterval: 50 }
export const POLLING_WATCH_OPTIONS = { usePolling: true, interval: 500, binaryInterval: 1000 } as const
const WSL_UNC_PATTERN = /^(?:\\\\\?\\UNC\\|\\\\|\/\/)wsl(?:\.localhost|\$)(?:[\\/]|$)/i
const NATIVE_WATCH_FALLBACK_CODES = new Set(['EISDIR', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'ENOSPC', 'EMFILE'])

/** Windows WSL2 shares expose Linux trees via 9P (`\\wsl.localhost\...` / `\\wsl$\...`), where `fs.watch` throws EISDIR. */
export function shouldUsePolling(workspace: string): boolean {
  return WSL_UNC_PATTERN.test(workspace)
}

/**
 * Close a chokidar watcher without leaving it without an error listener.
 *
 * Chokidar 4's `close()` synchronously calls `removeAllListeners()`, so any in-flight
 * `_addToNodeFs` / `readdirp` error emitted afterwards would throw inside `emit('error')`
 * and escape as an unhandled rejection.
 */
export function closeChokidarSafely(target: ReturnType<typeof chokidar.watch>): Promise<void> {
  const closing = target.close()
  target.on('error', () => undefined)
  return closing
}

export function createWorkspaceWatcher(options: WorkspaceWatcherOptions): WorkspaceWatcher {
  const workspaceReal = realpathSync(options.workspace)
  const tracked = new Set<string>()
  let closed = false
  let polling = shouldUsePolling(options.workspace) || shouldUsePolling(workspaceReal)

  const createInstance = (usePolling: boolean) => chokidar.watch([], {
    ignoreInitial: true,
    followSymlinks: false,
    depth: 0,
    ignored: options.ignored,
    awaitWriteFinish: WAIT,
    ...(usePolling ? POLLING_WATCH_OPTIONS : {}),
  })

  const fallbackToPolling = (failed: ReturnType<typeof chokidar.watch>) => {
    if (closed || polling || failed !== instance) return
    polling = true
    const next = attach(createInstance(true))
    instance = next
    void closeChokidarSafely(failed)
    for (const absolute of tracked) void next.add(absolute)
  }

  const attach = (target: ReturnType<typeof chokidar.watch>) => {
    target.on('all', (_event, path) => {
      if (closed || target !== instance) return
      const relative = path.startsWith(options.workspace)
        ? path.slice(options.workspace.length).replace(/^[\\/]+/, '').split(sep).join('/')
        : path.split(sep).join('/')
      options.onChange(relative)
    })
    target.on('error', (error: unknown) => {
      if (closed || target !== instance) return
      const code = (error as NodeJS.ErrnoException | undefined)?.code
      if (!polling && typeof code === 'string' && NATIVE_WATCH_FALLBACK_CODES.has(code)) {
        fallbackToPolling(target)
      }
      // Keep the error listener attached rather than closing the shared watcher:
      // chokidar's close() strips all listeners while a later add() resets `closed = false`,
      // turning subsequent errors into unhandled rejections.
    })
    return target
  }

  let instance = attach(createInstance(polling))

  const rules: WatchRules = {
    // A junction or symlink would drag the watcher out of the workspace, so it is refused. Resolving
    // as well catches `link/sub`, where the entry is a plain directory but lives elsewhere.
    isLink: absolute => {
      try {
        if (lstatSync(absolute).isSymbolicLink()) return true
        return escapesWorkspace(workspaceReal, realpathSync(absolute), sep)
      } catch { return true }
    },
    ignored: absolute => options.ignored(absolute),
  }

  const backend: WatchBackend = {
    add(absolute) {
      if (closed) return
      tracked.add(absolute)
      void instance.add(absolute)
    },
    // Measured with chokidar 4.0.3 in this exact configuration (depth 0, directory added on
    // its own): after unwatch() a write to a direct child produces no event, so no rebuild is
    // needed. The stale-closer behaviour only appears for recursive watchers, which this host
    // never uses.
    unwatch(absolute) {
      tracked.delete(absolute)
      if (closed) return
      void instance.unwatch(absolute)
    },
  }

  const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

  /**
   * Wait until chokidar reports the path as watched.
   *
   * `add()` returns before the underlying watcher exists (measured at ~7ms here, and a write in the
   * same tick is silently lost). Replying `files.ready` before that point hands the client a re-read
   * that cannot see the change it was meant to catch.
   */
  const waitArmed = async (absolutes: readonly string[], timeoutMs = 2000): Promise<void> => {
    const normalise = (value: string) => value.replace(/\\/g, '/').replace(/\/+$/, '')
    const wanted = absolutes.map(path => {
      let directory: boolean | undefined
      // External deletion, replacement or permission changes can race manifest validation.
      try { directory = lstatSync(path).isDirectory() } catch { /* Keep the bounded readiness wait. */ }
      return { path: normalise(path), directory, parent: normalise(dirname(path)), name: basename(path) }
    })
    const deadline = Date.now() + timeoutMs
    while (!closed && Date.now() < deadline) {
      const watched = new Map(Object.entries(instance.getWatched()).map(([path, entries]) => [normalise(path), entries]))
      // Chokidar keys are directories; an individually watched file appears in its parent's list.
      if (wanted.every(item => item.directory !== undefined && (item.directory ? watched.has(item.path) : watched.get(item.parent)?.includes(item.name)))) return
      await sleep(10)
    }
  }

  return {
    async apply(manifest) {
      if (closed) return { version: manifest.version, added: [], removed: [], skipped: [], watching: [] }
      const result = applyManifest(options.workspace, manifest, new Set(tracked), backend, rules, join)
      await waitArmed(result.watching.map(relative => relative === '' ? options.workspace : join(options.workspace, relative)))
      return result
    },
    watching() { return [...tracked] },
    async close() {
      if (closed) return
      closed = true
      tracked.clear()
      await closeChokidarSafely(instance)
    },
  }
}
