/** Access to DSH's client-side workspace and session stores for the in-workbench switcher. */
export interface WorkspaceChoice {
  id: string
  title: string
  path: string
  sessions: SessionChoice[]
}
export interface SessionChoice {
  id: string
  title: string
  blank: boolean
  active: boolean
}
interface SessionSummary {
  origin?: string
  title?: string
  blank?: boolean
  projectionValues?: { title?: string }
}
interface WorkspacesSnapshot {
  items?: readonly { workspaceId: string; title: string; path: string; sessionIds: readonly string[] }[]
  archivedSessionIds?: readonly string[]
  phase?: string
}
interface SessionsSnapshot {
  ids: readonly string[]
  byId: Record<string, SessionSummary>
  phase?: string
}
interface SnapshotStore<T> {
  getSnapshot(): T
  subscribe?(listener: () => void): () => void
}
interface UiWorkspace {
  archiveSession?(id: string): Promise<void>
  unarchiveSession?(id: string): Promise<void>
  openSession(id: string): void
  openWorkspace?(id: string, beforeOpen: (nextId: string | undefined) => void, options?: Record<string, unknown>): unknown
  startSession?(workspaceId?: string): void
}

/** The slice of DSH's client context the switcher needs, read through `ctx.get` like ui-conversation does. */
export interface DshNavigation {
  available: boolean
  canArchive: boolean
  setArchived(id: string, archived: boolean): Promise<void>
  subscribe(listener: () => void): () => void
  choices(activeSessionId?: string): WorkspaceChoice[]
  openSession(id: string, activeSessionId?: string): boolean
  openWorkspace(id: string): boolean
  startSession(workspaceId?: string): boolean
}

/** Build display rows from the two snapshot stores, keeping DSH's own workspace and session order. */
export function buildWorkspaceChoices(workspaces: WorkspacesSnapshot | undefined, sessions: SessionsSnapshot | undefined, activeSessionId?: string): WorkspaceChoice[] {
  if (workspaces?.items === undefined || sessions === undefined) return []
  const archivedSessionIds = new Set(workspaces.archivedSessionIds)
  return workspaces.items.map(workspace => ({
    id: workspace.workspaceId,
    title: workspace.title,
    path: workspace.path,
    sessions: workspace.sessionIds.flatMap(id => {
      if (archivedSessionIds.has(id)) return []
      const summary = sessions.byId[id]
      // Match Harness's workspace tree. Side and subagent conversations belong to their parent.
      if (!summary || summary.origin === 'subagent' || summary.origin === 'side') return []
      const active = id === activeSessionId
      const blank = summary.blank === true
      if (blank && !active) return []
      const title = blank ? '新会话' : (summary.title ?? summary.projectionValues?.title)?.trim() || '未命名会话'
      return [{ id, title, blank, active }]
    }),
  }))
}

/** Resolve the DSH client services; `get` returns undefined outside the web/desktop client. */
export function createDshNavigation(get: ((name: string) => unknown) | undefined): DshNavigation {
  const look = (name: string): unknown => { try { return get?.(name) } catch { return undefined } }
  const workspaces = () => look('workspaces') as { list?: SnapshotStore<WorkspacesSnapshot> } | undefined
  const sessions = () => look('sessions') as { list?: SnapshotStore<SessionsSnapshot> } | undefined
  const uiWorkspace = () => look('uiWorkspace') as UiWorkspace | undefined
  return {
    get available() { return workspaces()?.list !== undefined && sessions()?.list !== undefined },
    get canArchive() {
      const ui = uiWorkspace()
      return !!ui?.archiveSession && !!ui.unarchiveSession
    },
    async setArchived(id, archived) {
      const ui = uiWorkspace()
      if (!ui?.archiveSession || !ui.unarchiveSession) throw new Error('当前 DSH 不支持归档会话')
      // Let DSH reject active work. Never request that running tasks be stopped.
      if (archived) await ui.archiveSession(id)
      else await ui.unarchiveSession(id)
    },
    subscribe(listener) {
      const stopWorkspaces = workspaces()?.list?.subscribe?.(listener)
      const stopSessions = sessions()?.list?.subscribe?.(listener)
      return () => { stopWorkspaces?.(); stopSessions?.() }
    },
    choices(activeSessionId) {
      return buildWorkspaceChoices(workspaces()?.list?.getSnapshot(), sessions()?.list?.getSnapshot(), activeSessionId)
    },
    openSession(id, activeSessionId) {
      const navigation = uiWorkspace()
      // A row can be clicked after an archive but before React renders the store update.
      if (!navigation || !this.choices(activeSessionId).some(workspace => workspace.sessions.some(session => session.id === id))) return false
      navigation.openSession(id)
      return true
    },
    openWorkspace(id) {
      const navigation = uiWorkspace()
      if (navigation?.openWorkspace === undefined) return false
      void navigation.openWorkspace(id, () => undefined)
      return true
    },
    startSession(workspaceId) {
      const navigation = uiWorkspace()
      if (navigation?.startSession === undefined) return false
      navigation.startSession(workspaceId)
      return true
    },
  }
}
