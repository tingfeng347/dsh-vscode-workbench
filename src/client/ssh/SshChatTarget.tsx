import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { SshConnection } from '../../shared/types.ts'
import { api } from '../transport/api.ts'
import { Icon } from '../ui/Icon.tsx'

export interface SshChatStatus {
  available: boolean
  connected?: boolean
  target?: Pick<SshConnection, 'id' | 'label' | 'root'>
}

/** Execution-target control beside the native DSH composer. */
export function SshChatTarget({ conversationRoot, sessionId, visible, status, localName, onSelect, onOpenSsh }: {
  conversationRoot: HTMLElement | null
  sessionId: string
  visible: boolean
  status?: SshChatStatus
  localName?: string
  onSelect(id: string | null): Promise<void>
  onOpenSsh(): void
}) {
  const [host, setHost] = useState<HTMLElement>()
  const [choices, setChoices] = useState<SshConnection[]>()
  const [menuPosition, setMenuPosition] = useState<Record<string, string | number>>()
  const trigger = useRef<HTMLButtonElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  useEffect(() => {
    if (!visible || !status?.available || conversationRoot === null) return
    const node = document.createElement('div')
    node.className = 'dvw-ssh-chat-host'
    let statusRow: HTMLElement | null = null
    let frame = 0
    const attach = () => {
      const usage = conversationRoot.querySelector<HTMLButtonElement>('button[aria-label*="上下文已用"], button[title*="上下文已用"]')
      const nextStatusRow = usage?.parentElement ?? null
      // The first reply can begin before context usage is available. Keep the
      // control in the native dock, even while the status row is empty.
      const anchor = nextStatusRow ?? conversationRoot.querySelector<HTMLElement>('[data-composer-dock]')
      if (node.parentElement === anchor && statusRow === nextStatusRow) return
      statusRow?.removeAttribute('data-dvw-ssh-chat-status')
      statusRow = nextStatusRow
      if (!anchor) {
        node.remove()
        setHost(undefined)
        setChoices(undefined)
        return
      }
      statusRow?.setAttribute('data-dvw-ssh-chat-status', '')
      anchor.insertBefore(node, usage ?? null)
      setHost(node)
    }
    const observer = new MutationObserver(records => {
      if (frame !== 0 || !records.some(({ target }) => target instanceof Element
        && !target.closest('[data-conversation-scroll], .dvw-ssh-chat-host'))) return
      frame = requestAnimationFrame(() => {
        frame = 0
        attach()
      })
    })
    observer.observe(conversationRoot, { childList: true, subtree: true })
    attach()
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      statusRow?.removeAttribute('data-dvw-ssh-chat-status')
      node.remove()
      setHost(undefined)
    }
  }, [conversationRoot, visible, status?.available])

  useLayoutEffect(() => {
    if (choices === undefined) { setMenuPosition(undefined); return }
    const place = () => {
      const rect = trigger.current?.getBoundingClientRect()
      if (!rect) return
      const root = conversationRoot?.getBoundingClientRect()
      const width = Math.max(240, Math.min(380, (root?.width ?? 440) - 24, innerWidth - 24))
      const position = { left: Math.max(12, Math.min(rect.left, innerWidth - width - 12)), bottom: innerHeight - rect.top + 6, width }
      if (conversationRoot) {
        const styles = getComputedStyle(conversationRoot)
        const variables = [
          '--dsw-alias-bg-layer-1', '--dsw-alias-bg-layer-2', '--dsw-alias-bg-layer-3',
          '--dsw-alias-label-primary', '--dsw-alias-label-secondary', '--dsw-alias-label-tertiary',
          '--dsw-alias-border-l2', '--dsw-alias-border-l3',
          '--dsw-alias-interactive-bg-hover', '--dsw-alias-interactive-bg-active',
          '--dsw-menu-surface-fill', '--dsw-font-family',
        ]
        setMenuPosition({ ...position, ...Object.fromEntries(variables.map(name => [`--dvw-chat${name}`, styles.getPropertyValue(name)])) })
      }
      else setMenuPosition(position)
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [choices, conversationRoot])

  useEffect(() => {
    if (choices === undefined) return
    const close = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || event.target.closest('.dvw-ssh-chat-menu, .dvw-ssh-chat-trigger')) return
      setChoices(undefined)
    }
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [choices])

  if (host === undefined || !visible || !status?.available) return null
  const toggle = async () => {
    if (choices !== undefined) { setChoices(undefined); return }
    setBusy(true)
    setError(undefined)
    try { setChoices(await api<SshConnection[]>('ssh.connections', { sessionId })) }
    catch (cause) {
      setChoices([])
      setError(cause instanceof Error ? cause.message : String(cause))
    }
    finally { setBusy(false) }
  }
  const choose = async (id: string | null) => {
    setBusy(true)
    setError(undefined)
    try { await onSelect(id); setChoices(undefined) }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }
  const target = status.target
  const disconnected = target !== undefined && status.connected === false
  const label = target ? `${target.label}${disconnected ? '（已断开）' : ''}` : '选择 SSH'
  return createPortal(<div className="dvw-ssh-chat-target" onKeyDown={event => { if (event.key === 'Escape') setChoices(undefined) }}>
    <button ref={trigger} type="button" className="dvw-ssh-chat-trigger" disabled={busy} aria-expanded={choices !== undefined}
      aria-haspopup="menu" onClick={() => void toggle()} title={target ? `${label} · ${target.root}` : '选择 DSH 对话工作区'}>
      <Icon name={disconnected ? 'warning' : target ? 'remote' : 'folder'}/>
      <span>{label}</span>
    </button>
    {choices !== undefined && createPortal(<div className="dvw-ssh-chat-menu" role="menu" aria-label="选择 DSH 对话工作区" style={menuPosition}>
      <button type="button" role="menuitemradio" aria-checked={target === undefined} disabled={busy} onClick={() => void choose(null)}><Icon name={target === undefined ? 'check' : 'folder'}/><span>{localName ?? '本地工作区'}</span><small>本地</small></button>
      {choices.map(choice => <button key={choice.id} type="button" role="menuitemradio" aria-checked={target?.id === choice.id} disabled={busy}
        title={choice.root} onClick={() => void choose(choice.id)}><Icon name={target?.id === choice.id ? 'check' : 'server'}/><span>{choice.label}</span><small>{choice.root}</small></button>)}
      <button type="button" role="menuitem" disabled={busy} onClick={() => { setChoices(undefined); onOpenSsh() }}><Icon name="add"/>选择或添加 SSH 主机</button>
      {error && <div className="dvw-ssh-chat-error" role="alert">{error}</div>}
    </div>, document.body)}
  </div>, host)
}
