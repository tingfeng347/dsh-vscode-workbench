import type { DshReferenceInsert } from './dshComposer.ts'

interface ReferenceOccurrence {
  source: string
  ref: string
}

interface ReferenceInputShell {
  readonly snapshot: { draft: string; occurrences: readonly ReferenceOccurrence[] }
  readonly editor?: {
    getRootElement(): HTMLElement | null
    setRootElement(element: HTMLElement): void
  }
  readonly actions: {
    captureInsertion(): { start: number; end: number; draftRev: number }
    insertText(text: string, span: { start: number; end: number; draftRev: number }): boolean
  }
  insertReference(reference: DshReferenceInsert, span: { start: number; end: number; draftRev: number }): boolean
}

interface ReferenceInputHub {
  shell?(sessionId: string): ReferenceInputShell | undefined
}

interface ConversationInputService {
  input?: ReferenceInputHub
}

export interface ConversationReferenceInput {
  addReferences(sessionId: string, references: readonly DshReferenceInsert[], visibleComposer?: HTMLElement): boolean
}

const referenceKey = (occurrence: ReferenceOccurrence) => `${occurrence.source}\0${occurrence.ref}`

/**
 * Write native reference chips through the official per-session input machine.
 * A shared Lexical host can receive decorators from both conversation panes;
 * the input bridge avoids duplicate nodes and styles isolate duplicate faces.
 */
export function createConversationReferenceInput(
  getConversation: () => unknown,
): ConversationReferenceInput {
  const recentWrites = new WeakMap<ReferenceInputShell, Map<string, number>>()
  return {
    addReferences(sessionId, references, visibleComposer) {
      if (references.length === 0) return true
      const conversation = getConversation() as ConversationInputService | undefined
      let shell: ReferenceInputShell | undefined
      try {
        shell = conversation?.input?.shell?.(sessionId)
        // DSH shares one editor per session. A hidden composer can still own
        // its DOM root after the workbench or sidebar takes over the view.
        const editor = shell?.editor
        if (visibleComposer?.isConnected && editor && editor.getRootElement() !== visibleComposer) {
          editor.setRootElement(visibleComposer)
        }
      } catch {
        return false
      }
      if (shell === undefined) return false

      const existing = new Set(shell.snapshot.occurrences.map(referenceKey))
      const existingText = shell.snapshot.draft
      const recent = recentWrites.get(shell) ?? new Map<string, number>()
      const now = performance.now()
      const missing = references.filter(reference => {
        const key = referenceKey(reference)
        const insertedAt = recent.get(key)
        if (existing.has(key)
          || existingText.includes(reference.ref)
          || existingText.includes(reference.fallback)
          || (insertedAt !== undefined && now - insertedAt < 250)) return false
        existing.add(key)
        return true
      })
      if (missing.length === 0) return true
      let insertion = shell.actions.captureInsertion()
      if (shell.snapshot.draft && !/\s$/u.test(shell.snapshot.draft)) {
        if (!shell.actions.insertText(' ', insertion)) return false
        insertion = shell.actions.captureInsertion()
      }
      for (const [index, reference] of missing.entries()) {
        if (index > 0) insertion = shell.actions.captureInsertion()
        if (!shell.insertReference(reference, insertion)) return false
        recent.set(referenceKey(reference), now)
      }
      if (recent.size > 32) {
        for (const [key, insertedAt] of recent) {
          if (now - insertedAt >= 250) recent.delete(key)
        }
      }
      recentWrites.set(shell, recent)
      return true
    },
  }
}
