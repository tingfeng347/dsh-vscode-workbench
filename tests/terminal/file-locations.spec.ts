// @vitest-environment jsdom
import xterm, { type ILink } from '@xterm/xterm'
import { expect, it, vi } from 'vitest'
import { terminalFileLocations, terminalLinkProvider } from '../../src/client/terminal/fileLocations.ts'

it.each([
  ['  at fn (/repo/src/my file.ts:25:9)', '/repo', 'src/my file.ts', 25, 9],
  ['错误 "./中文 目录/a.ts":18:2', '/repo', '中文 目录/a.ts', 18, 2],
  ['错误 "src/my file.ts:10:4"', '/repo', 'src/my file.ts', 10, 4],
  ['C:\\Work\\src\\a.ts:3', 'c:\\work', 'src/a.ts', 3, 1],
  ['src/../Makefile:8: error', '/repo', 'Makefile', 8, 1],
] as const)('resolves %s against the workspace', (text, cwd, path, line, column) => {
  expect(terminalFileLocations(text, cwd)).toMatchObject([{ path, line, column }])
})

it('skips URL, outside, malformed and non-file locations', () => {
  const text = ['https://site.test/src/a.ts:4:2', 'file:///repo/x.ts:5', '/repo-old/x.ts:1',
    '../x.ts:1', 'src/../../x.ts:1', '~/x.ts:1', 'localhost:5173', '12:30:59', 'a.ts:0', 'a.ts:1:0', 'a.ts:99999999999999999999'].join('\n')
  expect(terminalFileLocations(text, '/repo')).toEqual([])
})

it('maps wrapped xterm cells to one link and opens only on modified left clicks', async () => {
  const terminal = new xterm.Terminal({ cols: 12, rows: 5 })
  try {
    await new Promise<void>(resolve => terminal.write('错误 src/中.ts:8:3', resolve))
    const open = vi.fn()
    const provider = terminalLinkProvider(terminal, '/repo', open)
    for (const y of [1, 2]) {
      let links: ILink[] | undefined
      provider.provideLinks(y, result => { links = result })
      expect(links).toMatchObject([{ text: 'src/中.ts:8:3', range: { start: { x: 6, y: 1 }, end: { x: 6, y: 2 } } }])
      for (const event of [{ button: 0 }, { button: 2, metaKey: true }, { button: 0, ctrlKey: true }, { button: 0, metaKey: true }]) {
        links![0]!.activate(new MouseEvent('click', event), links![0]!.text)
      }
    }
    expect(open.mock.calls).toEqual(Array.from({ length: 4 }, () => ['src/中.ts', 8, 3]))
  } finally {
    terminal.dispose()
  }
})
