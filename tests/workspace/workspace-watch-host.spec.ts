/**
 * Behavioural proof for the rule the design states: a collapsed directory stops notifying, and
 * expanding it again resumes. Asserting chokidar's internal bookkeeping (getWatched) cannot show
 * that, because a stale closer keeps firing even after unwatch() removes the entry.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import chokidar from 'chokidar'
import { afterAll, expect, it, vi } from 'vitest'
import { closeChokidarSafely, createWorkspaceWatcher, shouldUsePolling } from '../../src/host/watch/workspace-watch-host.ts'

const roots: string[] = []
const settle = (ms = 700) => new Promise<void>(resolve => setTimeout(resolve, ms))

afterAll(() => { for (const root of roots) rmSync(root, { recursive: true, force: true, maxRetries: 5 }) }, 60000)

it('notifies while a directory is expanded and goes quiet once it is collapsed', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dvw-host-watch-'))
  roots.push(root)
  mkdirSync(join(root, 'wide'))
  writeFileSync(join(root, 'wide', 'a.txt'), 'a')

  const events: string[] = []
  const watcher = createWorkspaceWatcher({ workspace: root, ignored: () => false, onChange: path => events.push(path) })

  await watcher.apply({ version: 1, paths: [''] })
  await watcher.apply({ version: 2, paths: ['', 'wide'] })
  await settle()

  writeFileSync(join(root, 'wide', 'b.txt'), 'b')
  await settle()
  expect(events.some(path => path === 'wide/b.txt' || path.startsWith('wide/'))).toBe(true)

  // Collapsing must stop the notifications, not merely drop a bookkeeping entry.
  events.length = 0
  await watcher.apply({ version: 3, paths: [''] })
  expect(watcher.watching()).toEqual([root])
  await settle()
  writeFileSync(join(root, 'wide', 'c.txt'), 'c')
  await settle()
  expect(events.filter(path => path.startsWith('wide/'))).toEqual([])

  // Re-expanding reads the directory fresh and resumes notifications.
  await watcher.apply({ version: 4, paths: ['', 'wide'] })
  await settle()
  writeFileSync(join(root, 'wide', 'd.txt'), 'd')
  await settle()
  expect(events.some(path => path.startsWith('wide/'))).toBe(true)

  await watcher.close()
}, 60000)

it('never watches a path that resolves outside the workspace', async () => {
  const outside = mkdtempSync(join(tmpdir(), 'dvw-outside-'))
  const root = mkdtempSync(join(tmpdir(), 'dvw-inside-'))
  roots.push(outside, root)
  mkdirSync(join(root, 'inner'))

  const watcher = createWorkspaceWatcher({ workspace: root, ignored: () => false, onChange: () => undefined })
  // A junction/symlink is platform-dependent to create portably, so assert on the pure rule the
  // host relies on: the resolved path of a sibling root is outside.
  const result = await watcher.apply({ version: 1, paths: ['', '../..'] })
  expect(result.skipped.map(row => row.reason)).toContain('outside')
  expect(result.watching).toEqual([''])
  await watcher.close()
}, 30000)
it('only reports ready once a write can actually be observed', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dvw-armed-'))
  roots.push(root)
  mkdirSync(join(root, 'live'))

  const events: string[] = []
  const watcher = createWorkspaceWatcher({ workspace: root, ignored: () => false, onChange: path => events.push(path) })

  // apply() resolves only when the watch is armed, so a write immediately afterwards must be seen.
  await watcher.apply({ version: 1, paths: ['', 'live'] })
  writeFileSync(join(root, 'live', 'instant.txt'), 'x')
  await settle(900)

  expect(events.some(path => path.startsWith('live/'))).toBe(true)
  await watcher.close()
}, 30000)

it('arms individual files promptly and observes a write immediately after ready', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dvw-file-armed-'))
  roots.push(root)
  mkdirSync(join(root, 'live'))
  writeFileSync(join(root, 'live', 'a.txt'), 'before')
  const events: string[] = []
  const watcher = createWorkspaceWatcher({ workspace: root, ignored: () => false, onChange: path => events.push(path) })
  try {
    const start = performance.now()
    await watcher.apply({ version: 1, paths: ['', 'live/a.txt'] })
    expect(performance.now() - start).toBeLessThan(1000)
    writeFileSync(join(root, 'live', 'a.txt'), 'after')
    await settle(500)
    expect(events).toContain('live/a.txt')
    const repeat = performance.now()
    await watcher.apply({ version: 2, paths: ['', 'live/a.txt'] })
    expect(performance.now() - repeat).toBeLessThan(1000)
  } finally { await watcher.close() }
}, 10000)

it('keeps watching when a file disappears while applying the manifest and is then recreated', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dvw-file-disappeared-'))
  roots.push(root)
  const file = join(root, 'a.txt')
  writeFileSync(file, 'before')
  let removed = false
  const events: string[] = []
  const watcher = createWorkspaceWatcher({
    workspace: root,
    ignored: absolute => {
      // External deletion between path validation and readiness inspection.
      if (absolute === file && !removed) { rmSync(file); removed = true }
      return false
    },
    onChange: path => events.push(path),
  })
  try {
    await expect(watcher.apply({ version: 1, paths: ['', 'a.txt'] })).resolves.toMatchObject({ watching: ['', 'a.txt'] })
    writeFileSync(file, 'recreated')
    await settle(500)
    expect(events).toContain('a.txt')
  } finally { await watcher.close() }
}, 10000)

it('enables polling up front for WSL UNC workspaces and leaves local paths native', () => {
  expect(shouldUsePolling('\\\\wsl.localhost\\Ubuntu-22.04\\home\\xp\\project')).toBe(true)
  expect(shouldUsePolling('\\\\wsl$\\Ubuntu-22.04\\home\\xp\\project')).toBe(true)
  expect(shouldUsePolling('\\\\WSL.LOCALHOST\\Debian\\tmp')).toBe(true)
  expect(shouldUsePolling('//wsl.localhost/Ubuntu-22.04/home/xp')).toBe(true)
  expect(shouldUsePolling('//wsl$/Ubuntu-22.04/home/xp')).toBe(true)
  expect(shouldUsePolling('\\\\?\\UNC\\wsl.localhost\\Ubuntu-22.04\\home\\xp')).toBe(true)
  expect(shouldUsePolling('\\\\?\\UNC\\wsl$\\Ubuntu-22.04\\home\\xp')).toBe(true)
  expect(shouldUsePolling('D:\\VSCODE\\wsl.localhost')).toBe(false)
  expect(shouldUsePolling('/home/xp/project')).toBe(false)
  expect(shouldUsePolling('\\\\fileserver\\share\\project')).toBe(false)
})

it('retains a safe error sink after closeChokidarSafely', async () => {
  const target = chokidar.watch([], { ignoreInitial: true })
  await closeChokidarSafely(target)
  expect(() => target.emit('error', Object.assign(new Error('late error'), { code: 'EISDIR' }))).not.toThrow()
})

it('falls back to polling on EISDIR instead of stripping listeners and crashing later adds', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dvw-eisdir-fallback-'))
  roots.push(root)
  mkdirSync(join(root, 'sub'))
  writeFileSync(join(root, 'sub', 'biosId.env'), 'v1')

  const realWatch = chokidar.watch.bind(chokidar)
  const instances: Array<ReturnType<typeof chokidar.watch>> = []
  const spy = vi.spyOn(chokidar, 'watch').mockImplementation((...args) => {
    const created = realWatch(...args)
    instances.push(created)
    return created
  })

  const events: string[] = []
  const watcher = createWorkspaceWatcher({ workspace: root, ignored: () => false, onChange: path => events.push(path) })
  try {
    await watcher.apply({ version: 1, paths: [''] })
    expect(instances).toHaveLength(1)
    const first = instances[0]!
    const eisdir = Object.assign(new Error('EISDIR: illegal operation on a directory, watch'), { code: 'EISDIR' })

    // Simulate fs.watch failing with EISDIR (as Windows 9P / WSL UNC shares do).
    first.emit('error', eisdir)
    // A second in-flight error on the failed instance must never throw for lack of an error listener.
    expect(() => first.emit('error', eisdir)).not.toThrow()
    // Should have switched to a new polling chokidar instance.
    expect(instances).toHaveLength(2)

    await watcher.apply({ version: 2, paths: ['', 'sub', 'sub/biosId.env'] })
    writeFileSync(join(root, 'sub', 'biosId.env'), 'v2')
    writeFileSync(join(root, 'sub', 'added.txt'), 'hi')
    await settle(1200)
    expect(events).toContain('sub/biosId.env')
    expect(events).toContain('sub/added.txt')
  } finally {
    spy.mockRestore()
    await watcher.close()
  }
}, 20000)

it('keeps watching and retains error handling after a transient non-fallback watcher error', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dvw-eperm-resilient-'))
  roots.push(root)
  mkdirSync(join(root, 'sub'))
  writeFileSync(join(root, 'sub', 'note.txt'), 'v1')

  const realWatch = chokidar.watch.bind(chokidar)
  const instances: Array<ReturnType<typeof chokidar.watch>> = []
  const spy = vi.spyOn(chokidar, 'watch').mockImplementation((...args) => {
    const created = realWatch(...args)
    instances.push(created)
    return created
  })

  const events: string[] = []
  const watcher = createWorkspaceWatcher({ workspace: root, ignored: () => false, onChange: path => events.push(path) })
  try {
    await watcher.apply({ version: 1, paths: ['', 'sub'] })
    const active = instances[0]!
    const eperm = Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' })

    active.emit('error', eperm)
    expect(() => active.emit('error', eperm)).not.toThrow()
    expect(instances).toHaveLength(1)

    await watcher.apply({ version: 2, paths: ['', 'sub', 'sub/note.txt'] })
    writeFileSync(join(root, 'sub', 'note.txt'), 'v2')
    await settle(700)
    expect(events).toContain('sub/note.txt')
  } finally {
    spy.mockRestore()
    await watcher.close()
  }
}, 15000)

const wslTestRoot = process.env.DSH_WSL_TEST_ROOT
it.skipIf(!wslTestRoot)('watches a real WSL UNC workspace without unhandled EISDIR rejections', async () => {
  const root = mkdtempSync(join(wslTestRoot!, 'dvw-wsl-'))
  roots.push(root)
  mkdirSync(join(root, 'sub'))
  writeFileSync(join(root, 'sub', 'biosId.env'), 'v1')

  const rejections: unknown[] = []
  const onRejection = (reason: unknown) => { rejections.push(reason) }
  process.on('unhandledRejection', onRejection)

  const events: string[] = []
  const watcher = createWorkspaceWatcher({ workspace: root, ignored: () => false, onChange: path => events.push(path) })
  try {
    await watcher.apply({ version: 1, paths: [''] })
    await watcher.apply({ version: 2, paths: ['', 'sub', 'sub/biosId.env'] })
    await settle(400)
    expect(rejections).toEqual([])

    writeFileSync(join(root, 'sub', 'biosId.env'), 'v2')
    writeFileSync(join(root, 'sub', 'added.txt'), 'new')
    await settle(1200)
    expect(events).toContain('sub/biosId.env')
    expect(events).toContain('sub/added.txt')

    events.length = 0
    await watcher.apply({ version: 3, paths: [''] })
    await settle(700)
    writeFileSync(join(root, 'sub', 'after-collapse.txt'), 'quiet')
    await settle(1200)
    expect(events.filter(path => path.startsWith('sub/'))).toEqual([])
    expect(rejections).toEqual([])
  } finally {
    process.off('unhandledRejection', onRejection)
    await watcher.close()
  }
}, 30000)
