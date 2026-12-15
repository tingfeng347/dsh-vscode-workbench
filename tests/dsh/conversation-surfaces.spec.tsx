// @vitest-environment jsdom
import { createElement } from 'react'
import { createEditor } from 'lexical'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { ReferenceChipNode } from '@deepseek-ai/dsh-client-ui-conversation/src/client/input/editor/chip-node.tsx'
import { ComposerContentEditable } from '@deepseek-ai/dsh-client-ui-conversation/src/client/input/editor/ComposerContentEditable.tsx'
import { DecoratorPortals } from '@deepseek-ai/dsh-client-ui-conversation/src/client/input/editor/DecoratorPortals.tsx'
import { dshReferenceInsert, insertIntoDshComposer } from '../../src/client/dsh/dshComposer.ts'
import { NativeConversation } from '../../src/client/dsh/nativeConversation.ts'
import { ConversationSurface, EmbeddedConversation, requestNativeConversation } from '../../src/client/dsh/ConversationSurface.tsx'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

vi.mock('@deepseek-ai/dsh-client-ui-conversation/src/client/input/editor/ReferenceChip.tsx', () => ({
  ReferenceChip: ({ label }: { label: string }) => createElement('span', null, label),
}))
it('keeps one chip when the shared editor moves between conversation surfaces', async () => {
  const sidebar = { openTabs: { getSnapshot: () => [] }, mounted: { getSnapshot: () => 's' }, active: () => undefined }
  const slots = { snapshot: () => [], subscribe: () => () => {} }
  const conversation = new NativeConversation(sidebar as never, slots as never)
  const editor = createEditor({ nodes: [ReferenceChipNode], onError: error => { throw error } })
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const token = Symbol('sidebar')
  function Surfaces({ active }: { active: 'main' | 'sidebar' }) {
    const embedded = active === 'sidebar' ? { sessionId: 's', token } : undefined
    const body = <div data-conversation-scroll>
      <div data-composer-card><ComposerContentEditable editor={editor} editable/><DecoratorPortals editor={editor}/></div>
    </div>
    const frame = <ConversationSurface sessionId="s" nativeConversation={conversation}>{body}</ConversationSurface>
    return <EmbeddedConversation.Provider value={embedded}>{frame}</EmbeddedConversation.Provider>
  }
  try {
    const getRangeAt = vi.spyOn(document.getSelection()!, 'getRangeAt').mockReturnValue({ getBoundingClientRect: () => new DOMRect() } as Range)
    await act(async () => root.render(<Surfaces active="main"/>))
    await act(async () => {
      expect(await insertIntoDshComposer(dshReferenceInsert('index.ts', { lines: { startLine: 159, endLine: 161 } }))).toBe(true)
    })
    const surface = document.createElement('div')
    document.body.append(surface)
    let release!: () => void
    await act(async () => {
      release = conversation.attach('s' as never, surface, false, token, 'conversation' as never)
    })
    await act(async () => root.render(<Surfaces active="sidebar"/>))
    expect(document.querySelectorAll('[data-composer-chip]')).toHaveLength(1)
    await act(async () => requestNativeConversation('s'))
    release()
    await act(async () => root.render(<Surfaces active="main"/>))
    expect(document.querySelectorAll('[data-composer-chip]')).toHaveLength(1)
    getRangeAt.mockRestore()
  } finally {
    await act(async () => root.unmount())
    document.body.replaceChildren()
  }
})

it('renders an active frame without a scroll marker and suppresses an inactive copy', async () => {
  const sidebar = { openTabs: { getSnapshot: () => [] }, mounted: { getSnapshot: () => 's' }, active: () => undefined }
  const slots = { snapshot: () => [], subscribe: () => () => {} }
  const conversation = new NativeConversation(sidebar as never, slots as never)
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const token = Symbol('sidebar')
  const body = <section data-opaque-conversation>conversation body</section>
  const renderSurface = (embedded: { sessionId: string; token: symbol } | undefined) => (
    <EmbeddedConversation.Provider value={embedded}>
      <ConversationSurface sessionId="s" nativeConversation={conversation}>{body}</ConversationSurface>
    </EmbeddedConversation.Provider>
  )
  try {
    await act(async () => root.render(renderSurface(undefined)))
    expect(host.querySelector('[data-opaque-conversation]')?.textContent).toBe('conversation body')

    const surface = document.createElement('div')
    let release!: () => void
    await act(async () => {
      release = conversation.attach('s' as never, surface, false, token, 'conversation' as never)
    })
    await act(async () => root.render(renderSurface({ sessionId: 's', token: Symbol('other') })))
    expect(host.querySelector('[data-opaque-conversation]')).toBeNull()
    release()
  } finally {
    await act(async () => root.unmount())
    document.body.replaceChildren()
  }
})

it('keeps resident and sidebar frames mounted together for the same session', async () => {
  const sidebar = { openTabs: { getSnapshot: () => [] }, mounted: { getSnapshot: () => 's' }, active: () => undefined }
  const slots = { snapshot: () => [], subscribe: () => () => {} }
  const conversation = new NativeConversation(sidebar as never, slots as never)
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const token = Symbol('sidebar')
  const frame = (surface: string) => (
    <ConversationSurface sessionId="s" nativeConversation={conversation}>
      <section data-surface={surface}>{surface}</section>
    </ConversationSurface>
  )

  try {
    const sidebarSurface = document.createElement('div')
    let release!: () => void
    await act(async () => {
      release = conversation.attach('s' as never, sidebarSurface, false, token, 'conversation' as never)
    })
    await act(async () => root.render(<>
      <EmbeddedConversation.Provider value={undefined}>{frame('resident')}</EmbeddedConversation.Provider>
      <EmbeddedConversation.Provider value={{ sessionId: 's', token }}>{frame('sidebar')}</EmbeddedConversation.Provider>
    </>))
    expect(host.querySelector('[data-surface="resident"]')?.textContent).toBe('resident')
    expect(host.querySelector('[data-surface="sidebar"]')?.textContent).toBe('sidebar')

    await act(async () => release())
    expect(host.querySelector('[data-surface="resident"]')?.textContent).toBe('resident')
    expect(host.querySelector('[data-surface="sidebar"]')).toBeNull()
  } finally {
    await act(async () => root.unmount())
    document.body.replaceChildren()
  }
})

it.each([false, true])('tracks the embedded scroll body with a Harness slot outlet: %s', async wrapped => {
  const sidebar = { active: () => undefined, mounted: { getSnapshot: () => undefined } }
  const conversation = new NativeConversation(sidebar as never, {} as never)
  const track = vi.spyOn(conversation, 'trackScroll').mockReturnValue(() => {})
  const host = document.createElement('div')
  const root = createRoot(host)
  const token = Symbol('sidebar')
  const release = conversation.attach('s' as never, host, false, token, 'conversation' as never)
  const body = <div data-conversation-scroll=""/>
  try {
    await act(async () => root.render(
      <EmbeddedConversation.Provider value={{ sessionId: 's', token }}>
        <ConversationSurface sessionId="s" nativeConversation={conversation}>
          {wrapped ? <div data-slot-children="conversation.hero.frame">{body}</div> : body}
        </ConversationSurface>
      </EmbeddedConversation.Provider>,
    ))
    expect(track).toHaveBeenCalledWith('s', host.querySelector('[data-conversation-scroll]'))
  } finally {
    await act(async () => root.unmount())
    release()
  }
})
