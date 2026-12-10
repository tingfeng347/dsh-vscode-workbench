import { ChildProcess, spawn } from 'node:child_process'
import { PassThrough } from 'node:stream'
import { expect, it, vi } from 'vitest'
import { run } from '../../src/host/host.ts'

vi.mock(import('node:child_process'), async importOriginal => ({
  ...await importOriginal(),
  spawn: vi.fn(),
}))

it('waits for the process to close after stopping at the output limit', async () => {
  const child = Object.assign(new ChildProcess(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    kill: vi.fn(() => true),
  })
  vi.mocked(spawn).mockReturnValueOnce(child)
  const consume = vi.fn(() => true)
  const completed = vi.fn()
  const result = run('rg', [], process.cwd(), undefined, undefined, undefined, consume).then(completed)

  try {
    child.stdout.write('result limit reached')
    expect(child.kill).toHaveBeenCalledOnce()
    child.stdout.write('buffered output')
    await Promise.resolve()
    expect(consume).toHaveBeenCalledExactlyOnceWith('result limit reached')
    expect(completed).not.toHaveBeenCalled()
  } finally {
    child.emit('close', null, 'SIGTERM')
    await result
  }

  expect(completed).toHaveBeenCalledExactlyOnceWith({ stdout: '', stderr: '', code: 0 })
})
