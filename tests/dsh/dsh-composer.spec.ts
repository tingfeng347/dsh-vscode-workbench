// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { copyDshComposer, dshReference, dshReferenceInsert, findDshComposer, insertIntoDshComposer, isAddToDshShortcut, referenceSeparator, synchronizeDshComposerSurfaces } from '../../src/client/dsh/dshComposer.ts'

afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals() })

describe('DSH chat references', () => {
  it('references files, folders and line-ranged selections', () => {
    expect(dshReference('src/client/App.tsx')).toBe('`src/client/App.tsx`')
    expect(dshReference('src/client', { directory: true })).toBe('`src/client/`')
    expect(dshReference('tsconfig.json', { selection: { text: '{\n  "jsx": "react-jsx"\n}\n', startLine: 1, endLine: 3 } })).toBe('`tsconfig.json:1-3`\n```json\n{\n  "jsx": "react-jsx"\n}\n```\n')
    expect(dshReference('a.ts', { selection: { text: 'x', startLine: 7, endLine: 7 } })).toBe('`a.ts:7`\n```ts\nx\n```\n')
    expect(dshReference('README.md', { selection: { text: '```sh\nls\n```', startLine: 2, endLine: 4 } })).toContain('````md\n```sh\nls\n```\n````')
  })

  it('builds native file and folder chips for the DSH composer', () => {
    expect(dshReferenceInsert('src/App.tsx')).toEqual({
      appearance: 'file',
      clipboardText: '@src/App.tsx',
      fallback: '`src/App.tsx`',
      label: 'App.tsx',
      ref: '@src/App.tsx',
      source: 'reference',
    })
    expect(dshReferenceInsert('src/client', { directory: true })).toMatchObject({
      appearance: 'folder',
      clipboardText: '@src/client/',
      label: 'client/',
      ref: '@src/client/',
    })
    expect(dshReferenceInsert('src/App.tsx', { selection: { text: 'x', startLine: 2, endLine: 4 } })).toMatchObject({
      clipboardText: '@src/App.tsx:2-4',
      label: 'App.tsx:2-4',
      ref: '@src/App.tsx:2-4',
    })
    expect(dshReferenceInsert('src/App.tsx', { lines: { startLine: 7, endLine: 9 } })).toMatchObject({
      clipboardText: '@src/App.tsx:7-9',
      fallback: '`src/App.tsx:7-9`',
      label: 'App.tsx:7-9',
      ref: '@src/App.tsx:7-9',
    })
  })

  it('separates references from an existing draft', () => {
    expect(referenceSeparator('', '`a`')).toBe('')
    expect(referenceSeparator('look at', '`a`')).toBe(' ')
    expect(referenceSeparator('look at', '`a:1`\n```\nx\n```\n')).toBe('\n')
    expect(referenceSeparator('look at\n', '`a`')).toBe('')
  })

  it('matches Ctrl/Cmd+Alt+K only', () => {
    const key = { ctrlKey: true, metaKey: false, altKey: true, shiftKey: false, code: 'KeyK', isComposing: false }
    expect(isAddToDshShortcut(key)).toBe(true)
    expect(isAddToDshShortcut({ ...key, ctrlKey: false, metaKey: true })).toBe(true)
    expect(isAddToDshShortcut({ ...key, altKey: false })).toBe(false)
    expect(isAddToDshShortcut({ ...key, shiftKey: true })).toBe(false)
  })
})

describe('DSH composer insertion', () => {
  it('prefers the composer inside the workbench conversation column', () => {
    document.body.innerHTML = '<div data-composer-card><textarea id="other"></textarea></div><div data-dvw-conversation-panel><div data-composer-card><textarea id="panel"></textarea></div></div>'
    expect(findDshComposer()?.id).toBe('panel')
  })

  it('finds the DSH Desktop Lexical composer', () => {
    document.body.innerHTML = '<div data-dvw-conversation-panel><div data-composer-card><div id="lexical" contenteditable="true" role="textbox" data-composer-input></div></div></div>'
    expect(findDshComposer()?.id).toBe('lexical')
  })

  it('mirrors a shell-owned draft into the other visible composer surface', () => {
    document.body.innerHTML = `
      <section data-dvw-conversation-panel>
        <div data-composer-card><div id="resident" contenteditable="true" data-composer-input></div></div>
      </section>
      <section data-dvw-native-conversation="visible">
        <div data-composer-card><div id="sidebar" contenteditable="true" data-composer-input><span data-composer-chip>README.md</span></div></div>
      </section>`
    const resident = document.querySelector<HTMLElement>('[data-dvw-conversation-panel]')!
    const sidebar = document.querySelector<HTMLElement>('[data-dvw-native-conversation="visible"]')!
    expect(copyDshComposer(sidebar, resident)).toBe(true)
    expect(document.querySelector('#resident')?.textContent).toBe('README.md')
    expect(document.querySelectorAll('#resident [data-composer-chip]')).toHaveLength(1)
  })

  it('transfers the shared Lexical root to either pane and mirrors subsequent edits', () => {
    document.body.innerHTML = `
      <section id="resident-root" data-dvw-conversation-panel>
        <div data-composer-card><div id="resident" contenteditable="true" data-composer-input><span data-composer-chip>README.md</span><span>before</span></div></div>
      </section>
      <section id="sidebar-root" data-dvw-native-conversation="visible">
        <div data-composer-card><div id="sidebar" contenteditable="true" data-composer-input><span data-composer-chip>README.md</span><span>before</span></div></div>
      </section>`
    const residentRoot = document.querySelector<HTMLElement>('#resident-root')!
    const sidebarRoot = document.querySelector<HTMLElement>('#sidebar-root')!
    const resident = document.querySelector<HTMLElement>('#resident')!
    const sidebar = document.querySelector<HTMLElement>('#sidebar')!
    let root = resident
    let onUpdate = () => {}
    const editor = {
      getRootElement: () => root,
      registerUpdateListener: (listener: () => void) => { onUpdate = listener; return () => { onUpdate = () => {} } },
      setRootElement: (next: HTMLElement | null) => {
        root = next ?? document.createElement('div')
      },
    }
    Object.assign(resident, { __lexicalEditor: editor })
    Object.assign(sidebar, { __lexicalEditor: null })

    const dispose = synchronizeDshComposerSurfaces([residentRoot, sidebarRoot])
    sidebar.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    expect(root).toBe(sidebar)
    expect(sidebar.querySelectorAll('[data-composer-chip]')).toHaveLength(1)
    sidebar.innerHTML = '<span data-composer-chip>README.md</span><span>edited in the toolbar conversation</span>'
    onUpdate()
    expect(resident.textContent).toBe('README.mdedited in the toolbar conversation')
    expect(resident.querySelectorAll('[data-composer-chip]')).toHaveLength(1)
    expect(sidebar.querySelectorAll('[data-composer-chip]')).toHaveLength(1)
    resident.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    expect(root).toBe(resident)
    dispose()
  })

  it('pastes into the Lexical composer at the end of the draft', async () => {
    class FakeTransfer { private value = ''; setData(_type: string, value: string) { this.value = value } getData() { return this.value } }
    class FakeClipboardEvent extends Event { clipboardData: FakeTransfer; constructor(type: string, init: { clipboardData: FakeTransfer; bubbles: boolean; cancelable: boolean }) { super(type, init); this.clipboardData = init.clipboardData } }
    vi.stubGlobal('DataTransfer', FakeTransfer); vi.stubGlobal('ClipboardEvent', FakeClipboardEvent)
    document.body.innerHTML = '<div data-composer-card><div contenteditable="true" data-composer-input>explain</div></div>'
    const input = document.querySelector<HTMLElement>('[data-composer-input]')!
    const pasted: string[] = []
    input.addEventListener('paste', event => { pasted.push((event as unknown as FakeClipboardEvent).clipboardData.getData()); event.preventDefault() })
    expect(await insertIntoDshComposer('`src/a.ts`')).toBe(true)
    expect(pasted).toEqual([' `src/a.ts` '])
    input.setAttribute('contenteditable', 'false')
    expect(await insertIntoDshComposer('`b`')).toBe(false)
  })

  it('inserts multiple native Lexical reference chips in one update while preserving the draft', async () => {
    document.body.innerHTML = '<div data-composer-card><div contenteditable="true" data-composer-input></div></div>'
    const input = document.querySelector<HTMLElement>('[data-composer-input]')!
    const state = {
      root: {
        children: [{
          children: [{ detail: 0, format: 0, mode: 'normal', style: '', text: 'explain', type: 'text', version: 1 }],
          direction: null,
          format: '',
          indent: 0,
          type: 'paragraph',
          version: 1,
        }],
        direction: null,
        format: '',
        indent: 0,
        type: 'root',
        version: 1,
      },
    }
    const setEditorState = vi.fn()
    ;(input as HTMLElement & {
      __lexicalEditor: {
        getEditorState(): { toJSON(): typeof state }
        parseEditorState(value: string): unknown
        setEditorState(value: unknown): void
        getRootElement(): HTMLElement | null
        focus(callback?: () => void): void
      }
    }).__lexicalEditor = {
      focus: callback => callback?.(),
      getEditorState: () => ({ toJSON: () => state }),
      getRootElement: () => input,
      parseEditorState: value => JSON.parse(value),
      setEditorState,
    }

    expect(await insertIntoDshComposer([dshReferenceInsert('src/a.ts'), dshReferenceInsert('docs with spaces', { directory: true })])).toBe(true)
    expect(setEditorState).toHaveBeenCalledOnce()
    const parsed = setEditorState.mock.calls[0]?.[0] as typeof state
    const children = parsed.root.children[0]!.children
    expect(children).toContainEqual({
      appearance: 'file',
      clipboardText: '@src/a.ts',
      invalid: false,
      label: 'a.ts',
      ref: '@src/a.ts',
      source: 'reference',
      type: 'reference-chip',
      version: 1,
    })
    expect(children.filter(node => node.type === 'reference-chip')).toMatchObject([
      { ref: '@src/a.ts', appearance: 'file' },
      { ref: '@"docs with spaces/"', appearance: 'folder' },
    ])
    expect(children.slice(0, 2)).toEqual([
      { detail: 0, format: 0, mode: 'normal', style: '', text: 'explain', type: 'text', version: 1 },
      { detail: 0, format: 0, mode: 'normal', style: '', text: ' ', type: 'text', version: 1 },
    ])
  })

  it('does not append a Lexical reference that is already in the draft', async () => {
    document.body.innerHTML = '<div data-composer-card><div contenteditable="true" data-composer-input></div></div>'
    const input = document.querySelector<HTMLElement>('[data-composer-input]')!
    const state = {
      root: {
        children: [{
          children: [
            { type: 'reference-chip', ref: '@src/a.ts:2', label: 'a.ts:2' },
            { detail: 0, format: 0, mode: 'normal', style: '', text: ' ', type: 'text', version: 1 },
          ],
          direction: null, format: '', indent: 0, type: 'paragraph', version: 1,
        }],
        direction: null, format: '', indent: 0, type: 'root', version: 1,
      },
    }
    const setEditorState = vi.fn()
    Object.assign(input, { __lexicalEditor: {
      getEditorState: () => ({ toJSON: () => structuredClone(state) }),
      getRootElement: () => input,
      parseEditorState: JSON.parse,
      setEditorState,
      focus: vi.fn(),
    } })

    expect(await insertIntoDshComposer(dshReferenceInsert('src/a.ts', { lines: { startLine: 2, endLine: 2 } }))).toBe(true)
    expect(setEditorState).not.toHaveBeenCalled()
  })

  it('deduplicates rapid Lexical writes even when the second write sees stale editor state', async () => {
    document.body.innerHTML = '<div data-composer-card><div contenteditable="true" data-composer-input></div></div>'
    const input = document.querySelector<HTMLElement>('[data-composer-input]')!
    const empty = {
      root: {
        children: [{
          children: [],
          direction: null, format: '', indent: 0, type: 'paragraph', version: 1,
        }],
        direction: null, format: '', indent: 0, type: 'root', version: 1,
      },
    }
    const setEditorState = vi.fn()
    Object.assign(input, { __lexicalEditor: {
      getEditorState: () => ({ toJSON: () => structuredClone(empty) }),
      getRootElement: () => input,
      parseEditorState: JSON.parse,
      setEditorState,
      focus: vi.fn(),
    } })
    const reference = dshReferenceInsert('src/race.ts', { lines: { startLine: 4, endLine: 4 } })

    expect(await Promise.all([insertIntoDshComposer(reference), insertIntoDshComposer(reference)])).toEqual([true, true])
    expect(setEditorState).toHaveBeenCalledOnce()
  })

  it('appends a multiline excerpt and its chip to Lexical in one edit', async () => {
    document.body.innerHTML = '<div data-composer-card><div contenteditable="true" data-composer-input></div></div>'
    const input = document.querySelector<HTMLElement>('[data-composer-input]')!
    const setEditorState = vi.fn()
    Object.assign(input, { __lexicalEditor: {
      getEditorState: () => ({ toJSON: () => ({ root: { children: [{ type: 'paragraph', children: [{ type: 'text', text: '先看这里' }] }] } }) }),
      parseEditorState: JSON.parse, setEditorState, focus: vi.fn(),
    } })
    expect(await insertIntoDshComposer({ text: 'Error!\r\n  at a.ts:3:4', references: [dshReferenceInsert('a.ts', { lines: { startLine: 3, endLine: 3 } })] })).toBe(true)
    expect(setEditorState).toHaveBeenCalledTimes(1)
    expect(setEditorState.mock.calls[0]![0].root.children[0].children).toMatchObject([
      { text: '先看这里' }, { type: 'linebreak' }, { text: 'Error!' }, { type: 'linebreak' },
      { text: '  at a.ts:3:4' }, { type: 'linebreak' }, { type: 'reference-chip', ref: '@a.ts:3' }, { text: ' ' },
    ])
  })

  it('keeps the exact selected output when it contains no file references', async () => {
    document.body.innerHTML = '<div data-composer-card><textarea>已有草稿</textarea></div>'
    expect(await insertIntoDshComposer({ text: 'AssertionError\n  expected 1, got 0', references: [] })).toBe(true)
    expect(document.querySelector('textarea')!.value).toBe('已有草稿\nAssertionError\n  expected 1, got 0')
  })

  it('drops hidden whitespace before the first reference chip', async () => {
    document.body.innerHTML = '<div data-composer-card><div contenteditable="true" data-composer-input>   </div></div>'
    const input = document.querySelector<HTMLElement>('[data-composer-input]')!
    const state = {
      root: {
        children: [
          {
            children: [{ detail: 0, format: 0, mode: 'normal', style: '', text: '   ', type: 'text', version: 1 }],
            direction: null,
            format: '',
            indent: 0,
            type: 'paragraph',
            version: 1,
          },
          {
            children: [],
            direction: null,
            format: '',
            indent: 0,
            type: 'paragraph',
            version: 1,
          },
        ],
        direction: null,
        format: '',
        indent: 0,
        type: 'root',
        version: 1,
      },
    }
    const setEditorState = vi.fn()
    ;(input as HTMLElement & {
      __lexicalEditor: {
        getEditorState(): { toJSON(): typeof state }
        parseEditorState(value: string): unknown
        setEditorState(value: unknown): void
        getRootElement(): HTMLElement | null
        focus(callback?: () => void): void
      }
    }).__lexicalEditor = {
      focus: callback => callback?.(),
      getEditorState: () => ({ toJSON: () => state }),
      getRootElement: () => input,
      parseEditorState: value => JSON.parse(value),
      setEditorState,
    }

    expect(await insertIntoDshComposer(dshReferenceInsert('src/a.ts'))).toBe(true)
    const parsed = setEditorState.mock.calls[0]?.[0] as typeof state
    expect(parsed.root.children).toHaveLength(1)
    expect(parsed.root.children[0]!.children).toEqual([
      expect.objectContaining({ type: 'reference-chip', label: 'a.ts' }),
      { detail: 0, format: 0, mode: 'normal', style: '', text: ' ', type: 'text', version: 1 },
    ])
  })

  it('appends through an input event and refuses a busy composer', async () => {
    document.body.innerHTML = '<div data-composer-card><textarea>explain</textarea></div>'
    const input = document.querySelector('textarea')!
    const seen: string[] = []
    input.addEventListener('input', () => seen.push(input.value))
    expect(await insertIntoDshComposer('`src/a.ts`')).toBe(true)
    expect(input.value).toBe('explain `src/a.ts` ')
    expect(seen).toEqual(['explain `src/a.ts` '])
    input.readOnly = true
    expect(await insertIntoDshComposer('`b`')).toBe(false)
    document.body.replaceChildren()
    expect(await insertIntoDshComposer('`b`')).toBe(false)
  })

})
