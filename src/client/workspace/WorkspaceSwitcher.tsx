import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from '../ui/Icon.tsx'
import type { SessionChoice, WorkspaceChoice } from '../dsh/dshNavigation.ts'
import type { WorkbenchColorScheme } from '../workbench/service.ts'

/** Centered switcher: existing workspaces, their sessions, and a new-workspace action. */
export function WorkspaceSwitcher({ choices, activeSessionId, unavailable, busy, error, theme, onCreate, onNewSession, onSetArchived, onSwitch, onOpenWorkspace, onClose }: {
  choices: WorkspaceChoice[]
  activeSessionId?: string
  unavailable: boolean
  busy: boolean
  error?: string
  theme?: WorkbenchColorScheme
  onCreate?(): void
  onNewSession(workspaceId?: string): void
  onSetArchived?(sessionId: string, archived: boolean): Promise<void>
  onSwitch(sessionId: string): void
  onOpenWorkspace(workspaceId: string): void
  onClose(): void
}) {
  const current = choices.find(workspace => workspace.sessions.some(session => session.id === activeSessionId))?.id
  const [expanded, setExpanded] = useState<string | undefined>(current ?? choices[0]?.id)
  const [pending, setPending] = useState<string>()
  const [lastArchived, setLastArchived] = useState<SessionChoice>()
  const [archiveError, setArchiveError] = useState<string>()
  async function changeArchive(session: SessionChoice, archived: boolean) {
    if (!onSetArchived || pending !== undefined) return
    setPending(session.id)
    setArchiveError(undefined)
    try {
      await onSetArchived(session.id, archived)
      setLastArchived(archived ? session : undefined)
    } catch (reason) {
      setArchiveError((archived ? '归档失败' : '撤销失败') + '：' + (reason instanceof Error ? reason.message : String(reason)))
    } finally {
      setPending(undefined)
    }
  }
  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [onClose])
  return createPortal(<div className="dvw-overlay dvw-workspace-layer" data-dvw-theme={theme}>
    <div className="dvw-workspace-backdrop" role="presentation" onMouseDown={onClose}>
    <section className="dvw-workspace-switcher" role="dialog" aria-modal="true" aria-label="打开工作区" onMouseDown={event => event.stopPropagation()}>
      <header><h2>打开工作区</h2><button className="dvw-icon" title="关闭" onClick={onClose}><Icon name="close"/></button></header>
      <div className="dvw-workspace-list">
        {unavailable ? <p className="dvw-workspace-empty">无法读取 DSH 的工作区列表，请重启 DSH 后再试。</p>
          : choices.length === 0 ? <p className="dvw-workspace-empty">还没有工作区，先新建一个。</p>
          : choices.map(workspace => <div className="dvw-workspace-group" key={workspace.id}>
            <div className="dvw-workspace-row" data-expanded={expanded === workspace.id}>
              <button className="dvw-workspace-toggle" aria-expanded={expanded === workspace.id} onClick={() => setExpanded(value => value === workspace.id ? undefined : workspace.id)}>
                <Icon name="folder-opened"/>
                <span className="dvw-workspace-title">{workspace.title}</span>
                <span className="dvw-workspace-path">{workspace.path}</span>
                <Icon name={expanded === workspace.id ? 'chevron-down' : 'chevron-right'}/>
              </button>
              <button className="dvw-icon dvw-workspace-enter" title="进入此工作区" onClick={() => onOpenWorkspace(workspace.id)}><Icon name="arrow-right"/></button>
            </div>
            {expanded === workspace.id && <div className="dvw-workspace-sessions">
              {workspace.sessions.length === 0 ? <p className="dvw-workspace-empty">此工作区还没有会话</p> : workspace.sessions.map(session => <div key={session.id} className="dvw-workspace-session-row" data-active={session.id === activeSessionId}>
                <button className="dvw-workspace-session" disabled={pending === session.id} onClick={() => onSwitch(session.id)}>
                  <Icon name="comment-discussion"/>
                  <span className="dvw-workspace-session-title">{session.title}</span>
                  {session.id === activeSessionId && <span className="dvw-workspace-current">当前</span>}
                </button>
                {onSetArchived && !session.blank && <button className="dvw-icon dvw-workspace-archive" title="归档会话" aria-label={`归档会话：${session.title}`} disabled={busy || pending !== undefined} onClick={() => void changeArchive(session, true)}>
                  <Icon name="archive"/>
                </button>}
              </div>)}
            </div>}
          </div>)}
      </div>
      {lastArchived && <div className="dvw-workspace-notice" role="status">
        <span className="dvw-workspace-session-title">已归档「{lastArchived.title}」</span>
        <button disabled={pending !== undefined} onClick={() => void changeArchive(lastArchived, false)}>撤销</button>
      </div>}
      {archiveError && <p role="alert" className="dvw-workspace-error">{archiveError}</p>}
      {error !== undefined && <p className="dvw-workspace-error">{error}</p>}
      <footer>
        <button className="dvw-workspace-new-session" disabled={unavailable} onClick={() => onNewSession(current)}><Icon name="add"/>新建会话</button>
        {onCreate && <button className="dvw-primary-button" disabled={busy} onClick={onCreate}>{busy ? '正在打开…' : '新建工作区…'}</button>}
        <button onClick={onClose}>取消</button>
      </footer>
    </section>
    </div>
  </div>, document.body)
}
