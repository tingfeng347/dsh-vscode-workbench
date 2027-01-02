import { useEffect, useMemo, useRef, useState, type ComponentProps } from 'react'
import type { GitDiff } from '../../shared/types.ts'
import { MonacoDiffEditor } from '../editor/MonacoEditor.tsx'
import { ApiError } from '../transport/api.ts'
import { Icon } from '../ui/Icon.tsx'

type Props = Omit<ComponentProps<typeof MonacoDiffEditor>, 'original' | 'modified' | 'blame'> & {
  diff: GitDiff
  applyHunk?(index: number): Promise<void>
}

// Monaco may split or combine nearby edits differently from Git. Always preview and
// submit the host's exact patch, never an index into Monaco's list of line changes.
function patchBlocks({ diff, staging }: GitDiff) {
  if (!staging?.hunks.length) return []
  const parts = diff.split(/(?=^@@ -)/m).slice(1)
  if (parts.length !== staging.hunks.length) return []
  const blocks = []
  for (const [index, patch] of parts.entries()) {
    const label = staging.hunks[index]!.label
    const header = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(label)
    if (!header || !patch.startsWith(label + '\n')) return []
    const start = [Number(header[1]), Number(header[3])] as const
    const count = [Number(header[2] ?? 1), Number(header[4] ?? 1)] as const
    const side = count[1] ? 1 : 0
    const range = count[side] > 1 ? `${start[side]}–${start[side] + count[side] - 1}` : start[side]
    blocks.push({ start, count, range, label, text: patch.slice(label.length + 1) })
  }
  return blocks
}

function PatchPreview({ text }: { text: string }) {
  // Render adjacent lines of one kind together, including large insertions.
  const sections = useMemo(() => {
    const runs: { kind: string; start: number; end: number }[] = []
    let start = 0
    while (start < text.length) {
      const newline = text.indexOf('\n', start)
      const end = newline === -1 ? text.length : newline + 1
      const kind = text[start] === '+' ? 'add' : text[start] === '-' ? 'remove' : 'context'
      const last = runs.at(-1)
      if (last?.kind === kind) last.end = end
      else runs.push({ kind, start, end })
      start = end
    }
    return runs
  }, [text])
  return <pre tabIndex={0} className="dvw-hunk-preview" aria-label="差异块内容"><code>{sections.map(run =>
    <span key={run.start} data-kind={run.kind}>{text.slice(run.start, run.end)}</span>)}</code></pre>
}

export function GitFileDiff({ diff, applyHunk, viewControls, reviewActions, ...props }: Props) {
  const blocks = useMemo(() => patchBlocks(diff), [diff])
  const [selected, setSelected] = useState<number>()
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<{ diff: GitDiff; message: string; stale: boolean }>()
  const error = failure?.diff === diff ? failure : undefined
  const controls = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const index = Math.min(selected ?? 0, blocks.length - 1)
  const block = blocks[index]
  const available = applyHunk !== undefined && block !== undefined
  const open = available && selected !== undefined
  const reverse = diff.staging?.mode === 'staged'
  const label = reverse ? '按块取消暂存' : '按块暂存'
  const action = reverse ? '取消暂存此块' : '暂存此块'
  const close = () => { setSelected(undefined); trigger.current?.focus() }
  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      if (!controls.current?.contains(event.target as Node)) setSelected(undefined)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing) { event.stopPropagation(); close() }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  const apply = async () => {
    if (busy || !available || error?.stale) return
    setBusy(true)
    setFailure(undefined)
    try { await applyHunk(index) }
    catch (cause) {
      const stale = cause instanceof ApiError && ['revision-conflict', 'network', 'invalid-response'].includes(cause.code)
      setFailure({ diff, stale, message: cause instanceof Error ? cause.message : String(cause) })
    }
    finally { setBusy(false) }
  }
  const staging = available ? {
    reverse,
    preview(side: 0 | 1, line: number) {
      const match = blocks.findIndex(({ start, count }) => line >= start[side] && line < start[side] + count[side])
      if (match >= 0) setSelected(match)
    },
  } : undefined
  const picker = available && <div className="dvw-hunk-tools" ref={controls}>
    <button type="button" ref={trigger} className="dvw-mode-button" aria-label={label} title={label} aria-expanded={open}
      onClick={() => setSelected(open ? undefined : 0)}><Icon name={reverse ? 'remove' : 'add'}/><span>{label}</span></button>
    {open && <section className="dvw-hunk-panel" role="dialog" aria-label={label}>
      <header>
        <button type="button" className="dvw-icon" aria-label="上一个 Git 差异块" disabled={busy || index === 0}
          onClick={() => setSelected(index - 1)}><Icon name="chevron-up"/></button>
        <select aria-label="选择 Git 差异块" title={block.label} value={index} disabled={busy} autoFocus
          onChange={event => setSelected(Number(event.target.value))}>
          {blocks.map((item, i) => <option key={i} value={i}>第 {i + 1} / {blocks.length} 块 · 第 {item.range} 行</option>)}
        </select>
        <button type="button" className="dvw-icon" aria-label="下一个 Git 差异块" disabled={busy || index === blocks.length - 1}
          onClick={() => setSelected(index + 1)}><Icon name="chevron-down"/></button>
        <button type="button" className="dvw-icon" aria-label="关闭差异块预览" onClick={close}><Icon name="close"/></button>
      </header>
      <PatchPreview key={diff.staging!.revision + ':' + index} text={block.text}/>
      {error && <div role="alert">{error.message}</div>}
      <footer>
        <span title={props.sourcePath}>{props.sourcePath}</span>
        <button type="button" className="dvw-hunk-apply" aria-label={action} disabled={busy || error?.stale} onClick={() => void apply()}>
          <Icon name={reverse ? 'remove' : 'add'}/>{busy ? '处理中…' : action}
        </button>
      </footer>
    </section>}
  </div>
  return <MonacoDiffEditor {...props} original={diff.original} modified={diff.modified} blame={diff.blame}
    reviewActions={reviewActions && { ...reviewActions, staging }} viewControls={<>{picker}{viewControls}</>}/>
}
