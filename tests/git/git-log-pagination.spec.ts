import { execFileSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { afterEach, expect, it, vi } from 'vitest'
import type { HostContext, WorkbenchWebServer } from '../../src/host/context.ts'
import { gitAction } from '../../src/host/host.ts'
import { apply } from '../../src/index.ts'
import type { GitCommit } from '../../src/shared/types.ts'

const fixtures: string[] = []
afterEach(async () => {
  await Promise.all(fixtures.splice(0).map(path => rm(path, { recursive: true, force: true })))
})

async function fixture(count: number) {
  const cwd = await mkdtemp(join(tmpdir(), 'dvw-git-log-'))
  fixtures.push(cwd)
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd })
  if (count > 0) {
    const commits = Array.from({ length: count }, (_, index) => {
      const subject = `Commit ${index + 1}`
      return `commit refs/heads/main\ncommitter Test <test@example.com> ${1700000000 + index} +0000\ndata ${subject.length}\n${subject}\n\n`
    }).join('')
    execFileSync('git', ['fast-import', '--quiet'], { cwd, input: commits })
  }
  return cwd
}

it('queries all 123 commits in pages of 50 and forwards the API offset to Git', async () => {
  const cwd = await fixture(123)
  const routes: Parameters<WorkbenchWebServer['register']>[0][] = []
  const disposers: Array<() => void> = []
  apply({
    connection: { requestRejection: () => undefined },
    sessions: { get: () => ({}) },
    workingDirectory: { get: () => cwd },
    webServer: {
      register: route => { routes.push(route); return () => {} },
      registerUpgrade: () => () => {},
    } satisfies WorkbenchWebServer,
    effect(callback: () => (() => void) | undefined) {
      const dispose = callback()
      if (dispose) disposers.push(dispose)
    },
  } as unknown as HostContext)
  try {
    const first = await gitAction(cwd, 'log') as GitCommit[]
    const request = Object.assign(Readable.from([JSON.stringify({ sessionId: 's', repository: '.', action: 'log', skip: 50 })]), {
      url: '/dsh-vscode/api/git.action', method: 'POST',
    })
    const response = Object.assign(new EventEmitter(), { writeHead: vi.fn(), end: vi.fn() })
    await routes.find(route => route.path === '/dsh-vscode/api')!.handler(request as unknown as IncomingMessage, response as unknown as ServerResponse)
    expect(response.writeHead).toHaveBeenCalledWith(200, expect.any(Object))
    const second = JSON.parse(response.end.mock.calls[0]![0]).value as GitCommit[]
    const third = await gitAction(cwd, 'log', undefined, undefined, '.', 100) as GitCommit[]
    expect([first.length, second.length, third.length]).toEqual([50, 50, 23])
    const expected = execFileSync('git', ['log', '--topo-order', '--format=%H'], { cwd, encoding: 'utf8' }).trim().split('\n')
    expect([...first, ...second, ...third].map(commit => commit.hash)).toEqual(expected)
    expect(await gitAction(cwd, 'log', undefined, undefined, '.', 150)).toEqual([])
  } finally {
    for (const dispose of disposers.reverse()) dispose()
  }
})

it('returns an empty first page for an unborn branch', async () => {
  expect(await gitAction(await fixture(0), 'log')).toEqual([])
})

it.each([-1, 1.5, '50', null, Number.MAX_SAFE_INTEGER + 1])('rejects an invalid offset %s', async skip => {
  await expect(gitAction(await fixture(0), 'log', undefined, undefined, '.', skip)).rejects.toMatchObject({ code: 'bad-request' })
})
