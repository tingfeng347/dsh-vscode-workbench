import type { IBufferCellPosition, ILink, ILinkProvider, Terminal } from '@xterm/xterm'

export interface TerminalFileLocation {
  path: string
  line: number
  column: number
  start: number
  end: number
}

function workspacePath(raw: string, cwd: string): string | undefined {
  let path = raw.replaceAll('\\', '/')
  const root = cwd.replaceAll('\\', '/').replace(/\/+$/, '')
  if (path.startsWith('//') || path.startsWith('~')) return
  if (path.startsWith('/') || /^[a-z]:\//i.test(path)) {
    const windows = /^[a-z]:\//i.test(path)
    const prefix = root + '/'
    if (!cwd || !(windows ? path.toLowerCase().startsWith(prefix.toLowerCase()) : path.startsWith(prefix))) return
    path = path.slice(prefix.length)
  }
  if (path.includes(':') || path.endsWith('/')) return
  const parts: string[] = []
  for (const part of path.split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') {
      if (parts.pop() === undefined) return
    } else parts.push(part)
  }
  return parts.length ? parts.join('/') : undefined
}

// Quoted paths can enclose the coordinates or end immediately before them.
// Parenthesized stack frames also commonly contain unquoted spaces.
const quotedPath = /"([^"\r\n]+)"|'([^'\r\n]+)'/
const enclosedPath = /(?<=[("'\x60])((?:[A-Za-z]:)?[^:()"'\r\n]+)(?=:\d+(?::\d+)?[)"'\x60])/
const barePath = /((?:[A-Za-z]:)?[^\s:"'\x60()[\]<>]+)/
const coordinates = /:(\d+)(?::(\d+))?(?=$|[\s:),.;"'\x60\]])/
const tokenStart = /(?<![^\s("'\x60\[])/
const locationPattern = new RegExp(
  tokenStart.source + '(?:' + [quotedPath, enclosedPath, barePath].map(pattern => pattern.source).join('|') + ')' + coordinates.source,
  'gu',
)

export function terminalFileLocations(text: string, cwd: string): TerminalFileLocation[] {
  const locations: TerminalFileLocation[] = []
  for (const match of text.matchAll(locationPattern)) {
    const path = workspacePath(match[1] ?? match[2] ?? match[3] ?? match[4]!, cwd)
    const line = Number(match[5])
    const column = Number(match[6] ?? 1)
    if (!path || !Number.isSafeInteger(line) || line < 1 || !Number.isSafeInteger(column) || column < 1) continue
    // Avoid timestamps, host:port and other bare words in normal output.
    if (!/[./\\]/.test(path) && !/^(?:Makefile|Dockerfile|Rakefile|Gemfile|Jenkinsfile|LICENSE|README)$/.test(path)) continue
    locations.push({ path, line, column, start: match.index, end: match.index + match[0].length })
  }
  return locations
}

export function terminalLinkProvider(terminal: Terminal, cwd: string, open: (path: string, line: number, column: number) => void): ILinkProvider {
  return {
    provideLinks(y, callback) {
      const buffer = terminal.buffer.active
      let first = y - 1
      let last = first
      // Bound hover work for programs that print enormous unbroken lines.
      while (first >= 0 && buffer.getLine(first)?.isWrapped && y - first <= 32) first--
      while (buffer.getLine(last + 1)?.isWrapped && last - y < 32) last++
      if (first < 0 || buffer.getLine(first)?.isWrapped || buffer.getLine(last + 1)?.isWrapped) return callback(undefined)
      let text = ''
      const positions: IBufferCellPosition[] = []
      const cell = buffer.getNullCell()
      for (let row = first; row <= last; row++) {
        const line = buffer.getLine(row)
        if (!line) return callback(undefined)
        for (let x = 0; x < Math.min(line.length, terminal.cols); x++) {
          const value = line.getCell(x, cell)
          if (!value || !value.getWidth()) continue
          // xterm may leave the last column empty before wrapping a wide glyph.
          if (!value.getChars() && x === terminal.cols - 1 && row < last && buffer.getLine(row + 1)?.getCell(0)?.getWidth() === 2) continue
          const chars = value.getChars() || ' '
          const position = { x: x + 1, y: row + 1 }
          for (let i = 0; i < chars.length; i++) positions.push(position)
          text += chars
        }
      }
      callback(terminalFileLocations(text, cwd).map<ILink>(location => ({
        range: { start: positions[location.start]!, end: positions[location.end - 1]! },
        text: text.slice(location.start, location.end),
        activate(event) {
          if (event.button === 0 && (event.metaKey || event.ctrlKey)) open(location.path, location.line, location.column)
        },
      })).filter(link => link.range.start.y <= y && y <= link.range.end.y))
    },
  }
}
