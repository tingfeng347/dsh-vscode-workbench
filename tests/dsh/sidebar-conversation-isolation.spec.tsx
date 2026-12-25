// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { ConversationSidebarTab, inject } from '../../src/client/index.tsx'
import { NATIVE_CONVERSATION_REQUEST_EVENT } from '../../src/client/dsh/ConversationSurface.tsx'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

vi.mock('@deepseek-ai/dsh-api-terminal-controller/client', () => ({
  inject: ['remote', 'remote.terminal', 'connection'],
  ClientTerminals: class { retainTabs() {} },
}))

it('uses the terminal dependency exported by Harness 0.3 without requiring the 0.4 namespace', () => {
  expect(inject).toContain('remote.terminal')
  expect(inject).not.toContain('remote:terminal')
})

it('attaches the sidebar conversation without asking the workbench to switch its conversation surface', async () => {
  const attach = vi.fn(() => () => {})
  const request = vi.fn()
  window.addEventListener(NATIVE_CONVERSATION_REQUEST_EVENT, request)
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const onWorkspaceSelected = vi.fn()
  const renderFactorySlot = vi.fn((_name: string, _input: unknown) => createElement('div', { 'data-sidebar-conversation-body': '' }))
  const props = {
    sessionId: 's',
    service: {},
    nativeConversation: { attach },
    useTabInfo: () => ({ tab: { id: 'conversation', visible: true }, panel: { isFloating: false } }),
    useSession: <T,>(selector: (session: Record<string, unknown>) => T) =>
      selector({ openState: 'open', promptAttempted: false, running: false, blank: true, awaitingFirstTurn: true }),
    useSessions: <T,>(selector: (sessions: { byId: Record<string, Record<string, unknown>> }) => T) =>
      selector({ byId: { s: { blank: true, displayTitle: '测试会话' } } }),
    useConversation: <T,>(selector: (conversation: { activeTargets: Set<string> }) => T) =>
      selector({ activeTargets: new Set<string>() }),
    useStore: <T,>(selector: (store: { view: string }) => T) => selector({ view: 'conversation' }),
    renderFactorySlot,
    onWorkspaceSelected,
    useConversationViews: () => [],
    useEntryPins: () => [],
    useEntryActions: () => false,
    selectView: vi.fn(),
    setPinned: vi.fn(),
  }
  try {
    await act(async () => root.render(createElement(ConversationSidebarTab, props as never)))
    expect(attach).toHaveBeenCalledOnce()
    expect(renderFactorySlot.mock.calls[0]?.[1]).toMatchObject({ variant: 'embedded', hero: true, onWorkspaceSelected })
    expect(request).not.toHaveBeenCalled()
  } finally {
    await act(async () => root.unmount())
    window.removeEventListener(NATIVE_CONVERSATION_REQUEST_EVENT, request)
    host.remove()
  }
})
