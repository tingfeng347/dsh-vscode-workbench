import { createContext, isValidElement, useContext, useLayoutEffect, useRef, type ReactElement, type ReactNode } from 'react'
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
  const scrollport = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (embedded !== undefined && active && scrollport.current !== null) return nativeConversation.trackScroll(sessionId, scrollport.current)
  }, [active, embedded, nativeConversation, sessionId])
  if (!active) return null
  if (!isValidElement(children) || !Object.hasOwn(children.props, 'data-conversation-scroll')) return children
  const body = children as ReactElement<{ children?: ReactNode; ref?: typeof scrollport }>
  return <>{embedded === undefined ? children : <body.type {...body.props} ref={scrollport}/>}</>
}
