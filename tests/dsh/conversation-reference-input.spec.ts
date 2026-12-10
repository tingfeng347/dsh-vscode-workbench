import { expect, it, vi } from 'vitest'
import { createConversationReferenceInput } from '../../src/client/dsh/conversationReferenceInput.ts'
import { dshReferenceInsert } from '../../src/client/dsh/dshComposer.ts'

it('writes one native reference chip through the official session shell', () => {
  const insertText = vi.fn(() => true)
  const insertReference = vi.fn(() => true)
  const shell = {
    snapshot: {
      draft: '',
      occurrences: [] as Array<{ source: string; ref: string }>,
    },
    actions: {
      captureInsertion: () => ({ start: 0, end: 0, draftRev: 1 }),
      insertText,
    },
    insertReference,
  }
  const input = createConversationReferenceInput(() => ({ input: { shell: () => shell } }))
  const reference = dshReferenceInsert('README.md', { lines: { startLine: 2, endLine: 2 } })

  expect(input.addReferences('s', [reference])).toBe(true)
  expect(input.addReferences('s', [reference])).toBe(true)
  expect(insertText).not.toHaveBeenCalled()
  expect(insertReference).toHaveBeenCalledOnce()
  expect(insertReference).toHaveBeenCalledWith(reference, { start: 0, end: 0, draftRev: 1 })

  shell.snapshot.occurrences.push({ source: reference.source, ref: reference.ref })
  expect(input.addReferences('s', [reference])).toBe(true)
  expect(insertReference).toHaveBeenCalledOnce()

  shell.snapshot.occurrences.length = 0
  shell.snapshot.draft = '@README.md:2 '
  expect(input.addReferences('s', [reference])).toBe(true)
  expect(insertReference).toHaveBeenCalledOnce()

  // Older drafts may still contain the Markdown fallback.
  shell.snapshot.draft = '`README.md:2` '
  expect(input.addReferences('s', [reference])).toBe(true)
  expect(insertReference).toHaveBeenCalledOnce()
})

it('separates a native chip from existing draft text', () => {
  const insertText = vi.fn(() => true)
  const captureInsertion = vi.fn()
    .mockReturnValueOnce({ start: 4, end: 4, draftRev: 1 })
    .mockReturnValueOnce({ start: 5, end: 5, draftRev: 2 })
  const insertReference = vi.fn(() => true)
  const shell = {
    snapshot: { draft: 'note', occurrences: [] as Array<{ source: string; ref: string }> },
    actions: { captureInsertion, insertText },
    insertReference,
  }
  const input = createConversationReferenceInput(() => ({ input: { shell: () => shell } }))
  const reference = dshReferenceInsert('README.md', { lines: { startLine: 2, endLine: 2 } })

  expect(input.addReferences('s', [reference])).toBe(true)
  expect(insertText).toHaveBeenCalledWith(' ', { start: 4, end: 4, draftRev: 1 })
  expect(insertReference).toHaveBeenCalledWith(reference, { start: 5, end: 5, draftRev: 2 })
})

it('binds the visible composer before writing a reference into the shared editor', () => {
  const hiddenComposer = { textContent: '' } as HTMLElement
  const visibleComposer = { textContent: '', isConnected: true } as HTMLElement
  let attached = hiddenComposer
  const editor = {
    getRootElement: () => attached,
    setRootElement: vi.fn((element: HTMLElement) => { attached = element }),
  }
  const reference = dshReferenceInsert('src/app.ts', { lines: { startLine: 18, endLine: 20 } })
  const shell = {
    editor,
    snapshot: { draft: '', occurrences: [] },
    actions: { captureInsertion: () => ({ start: 0, end: 0, draftRev: 1 }) },
    insertReference: vi.fn(() => { attached.textContent = reference.label; return true }),
  }
  const input = createConversationReferenceInput(() => ({ input: { shell: () => shell } }))

  expect(input.addReferences('s', [reference], visibleComposer)).toBe(true)
  expect(visibleComposer.textContent).toBe('app.ts:18-20')
  expect(hiddenComposer.textContent).toBe('')
  expect(editor.setRootElement).toHaveBeenCalledExactlyOnceWith(visibleComposer)
})
