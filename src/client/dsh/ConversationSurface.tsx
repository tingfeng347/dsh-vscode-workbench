import { createContext, useContext, useLayoutEffect, type ReactNode } from 'react'
import { useNativeConversation, type NativeConversation } from './nativeConversation.ts'

export const NATIVE_CONVERSATION_REQUEST_EVENT = 'dvw-workbench-native-conversation-request'
export const EmbeddedConversation = createContext<{ sessionId: string; token: symbol } | undefined>(undefined)

export function requestNativeConversation(sessionId: string): void {
  window.dispatchEvent(new CustomEvent(NATIVE_CONVERSATION_REQUEST_EVENT, { detail: { sessionId } }))
}

/** Give the session's shared Lexical editor exactly one rendered composer. */
export function ConversationSurface({ children, sessionId, nativeConversation }: {
  children: ReactNode
  sessionId: string
  nativeConversation: NativeConversation
}) {
  const embedded = useContext(EmbeddedConversation)
  const nativeSurface = useNativeConversation(nativeConversation, sessionId)
  // The workbench conversation and the native sidebar are independent panes.
  // Keep the resident pane mounted whenever it is the current presentation.
  // Reference decorators can share a Lexical host, so their duplicate React
  // faces are isolated in CSS without unmounting either conversation body.
  const active = embedded === undefined || embedded.token === nativeSurface?.token
  useLayoutEffect(() => {
    if (!embedded || !active) return
    // Harness 0.3 wraps the scroll body in a slot outlet. Keep the owner's subtree and ref intact.
    const scrollport = nativeSurface?.root.querySelector<HTMLElement>('[data-conversation-scroll]')
    if (scrollport) return nativeConversation.trackScroll(sessionId, scrollport)
  }, [active, embedded, nativeConversation, nativeSurface, sessionId])
  return active ? children : null
}
