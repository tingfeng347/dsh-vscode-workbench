import { navigationScrollBehavior, scrollNavigationLeft } from '../ui/navigationScroll.ts'
import { copyText } from '../ui/clipboard.ts'
import { CommitHover } from '../git/CommitHover.tsx'
import { ChangeList, ScmMenu, type GitChangesView, type ScmCommand } from '../git/ScmMenu.tsx'
import { GitTools, type GitToolsSelection } from '../git/GitTools.tsx'
import { GIT_LOG_PAGE_SIZE } from '../../shared/git.ts'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { CSSProperties, DragEvent, KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { CancellationToken, languages, Uri } from 'monaco-editor'
import type { FileDocument, FileEntry, GitBlameSource, GitBranch, GitChange, GitCommit, GitCommitFile, GitCommitPreview, GitDiff, GitRepository, GitStatus } from '../../shared/types.ts'
import { ApiError, api, readApiResponse } from '../transport/api.ts'
import { AiReviewController, latestReviewFollowChange, locateReviewChange, type AiReviewSnapshot, type ReviewChange, type ReviewMode } from '../editor/aiReview.ts'
import type { VscodeWorkbench, WorkbenchColorScheme, WorkbenchTheme, WorkbenchView } from './service.ts'
import { Icon } from '../ui/Icon.tsx'
import { SearchView } from '../search/SearchView.tsx'
import { PanelResizer, resizedPanelWidth } from './PanelResizer.tsx'
import { SSHView } from '../ssh/SSHView.tsx'
import { SshChatTarget, type SshChatStatus } from '../ssh/SshChatTarget.tsx'
import { requestSshTerminal } from '../ssh/SSHRemoteTerminal.tsx'
import { isRemoteFileUri, remoteFileParts, remoteFileUri, remotePreviewUrl } from '../ssh/ssh.ts'
import { FileIcon } from '../workspace/FileIcon.tsx'
import { branchErrorMessage, gitActionErrorNotice, noStagedCommitNotice, type GitActionNotice } from '../git/gitError.ts'
import { MarkdownPreview, markdownHeadings } from '../preview/MarkdownPreview.tsx'
import type { MarkdownHeading } from '../preview/MarkdownPreview.tsx'
import { GitFileDiff } from '../git/GitFileDiff.tsx'
import { MonacoEditor, type GitDiffStyle, isMacPlatform, loadMonaco, preloadMonaco, retainEditorModels } from '../editor/MonacoEditor.tsx'
import { DshConversationMenu, DshConversationPanel, DshConversationTheme, DshReviewActions, type DshConversationMenus } from '../dsh/DshConversationPanel.tsx'
import { installConversationNavigation } from '../dsh/conversationNavigation.ts'
import { DshMark } from '../ui/DshMark.tsx'
import { DshPanelPage } from '../dsh/DshPanelPage.tsx'
import { fitNativeSidebarLayout, openNativeSidebarOnly, useNativeSidebar } from '../dsh/nativeSidebar.ts'
import { useNativeConversation, useNativeConversationAvailable, type NativeConversation } from '../dsh/nativeConversation.ts'
import type { ConversationReferenceInput } from '../dsh/conversationReferenceInput.ts'
import type { ISidebarRight } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import { createLeaf, dropPosition, dropPaneCount, MAX_PANES, paneAtPoint, paneCount, normalizeLayout, removeGroup, setRatio, splitForDrop, type PaneDropPosition, type PaneNode, type SplitDirection } from './panes.ts'
import { PaneDropPreview } from './PaneDropPreview.tsx'
import { moveTabToGroup, swapActiveTab } from './tabs.ts'
import { RESTORE_STEP_MS, shouldPauseRestore, splitRestore } from '../workspace/restore.ts'
import { getWatchExpanded, mergeWatchPaths, nextRetryDelay, setWatchExpanded } from '../workspace/watch-paths.ts'
import { debugController } from '../debug/debug.ts'
import type { NativeBrowser } from '../dsh/browser.ts'
import { dshPanelLabel } from '../dsh/dshPanels.ts'
import { ActivityBar, normalizeActivityLayout, normalizeActivityOrder } from './ActivityBar.tsx'
import { WorkspaceSwitcher } from '../workspace/WorkspaceSwitcher.tsx'
import { CenteredOpenWith, openExternal } from '../workspace/OpenWith.tsx'
import type { DshNavigation, WorkspaceChoice } from '../dsh/dshNavigation.ts'
import { languageServerIdForPath, LspManager, type LspRuntimeStatus, type LspServerStatus, type RenamePreviewFile } from '../lsp/lsp.ts'
import { LspWorkspaceDocuments } from '../lsp/lspWorkspace.ts'
import { terminalFileLocations } from '../terminal/fileLocations.ts'
import { ProblemsPanel, type Problem } from '../lsp/ProblemsPanel.tsx'
import { TS_INTELLISENSE_KEY, disposeTypeScriptProject, indexTypeScriptProject, refreshIndexedFiles, tsIntellisenseEnabled, typeScriptProjectStatus, projectModelPath, workspacePathFromModel } from '../editor/typescriptProject.ts'
import { ADD_TO_DSH_SHORTCUT, copyDshComposer, dshReferenceInsert, findDshComposer, insertIntoDshComposer, isAddToDshShortcut, synchronizeDshComposerSurfaces, type DshLineRange, type DshDraftInsert, type DshReferenceOptions } from '../dsh/dshComposer.ts'
import { DocumentPreview, documentPreviewKind, type DocumentPreviewKind } from '../preview/documentPreview.tsx'
import { ImagePreview } from '../preview/ImagePreview.tsx'
import type { PreviewView } from '../preview/PreviewViewport.tsx'
import { toggleTerminal } from './shortcuts.ts'
import { openWorkbenchWebSocket } from '../transport/websocket.ts'
import { resetWorkspaceDocuments, WorkspaceRequestScope } from '../workspace/workspaceState.ts'
import { WorkbenchSettings } from '../settings/SettingsPanel.tsx'
import { settingsHost } from '../settings/settingsHost.ts'
import { applyFloatGesture, clampFloatRect, defaultFloatRect, FLOAT_BAR_HEIGHT, FLOAT_MAX_KEY, FLOAT_RECT_KEY, readFloatMax, readFloatRect, readOpenMode, writeOpenMode, type FloatGesture, type FloatRect, type WorkbenchOpenMode } from './floatWindow.ts'
import type { CommitDetail, CommitLanguage, CommitMessagePreferences, CommitModelCatalog, CommitModelOption, CommitModelSelection } from '../../shared/commit-message.ts'
import type { InlineCompletionMode } from '../../shared/inline-completion.ts'
import type { InlineCompletionSettings } from '../editor/inlineCompletion.ts'
import { isPathWithin, outermostTreeEntries, remapPath, remapTreeSelectionPaths, selectAllTreePaths, selectTreePath, type TreeSelection } from '../workspace/treeSelection.ts'

interface GitDiffTarget {
  path: string
  repository?: string
  mode: 'worktree' | 'staged' | 'untracked'
}

function scopeGitDiff(diff: GitDiff, repository?: string): GitDiff {
  if (!diff.blame || repository === undefined) return diff
  const scoped = (source?: GitBlameSource) => source?.kind === 'commit' || source?.kind === 'index' || source?.kind === 'worktree'
    ? { ...source, repository } : source
  return { ...diff, blame: { original: scoped(diff.blame.original), modified: scoped(diff.blame.modified) } }
}

interface Tab extends FileDocument { gitTarget?: GitDiffTarget; referenceUri?: string; instance?: symbol; dirty: boolean; draft: string; draftSession?: string; loaded?: boolean; loadError?: string; line?: number; endLine?: number; column?: number; highlight?: string; focusOnReveal?: boolean; external?: boolean; preview?: boolean; title?: string; diff?: GitDiff; diffSourcePath?:string; imageUrl?:string; documentPreview?:DocumentPreviewKind; documentUrl?:string }
function readWorkspaceDrafts(sessionId: string, cwd: string): Map<string, Tab> {
  const drafts = new Map<string, Tab>()
  const saved: unknown = JSON.parse(localStorage.getItem(`dvw:drafts:${sessionId}:${cwd}`) ?? '[]')
  if (!Array.isArray(saved)) return drafts
  for (const row of saved) {
    if (!row || typeof row.path !== 'string' || typeof row.content !== 'string' || typeof row.draft !== 'string' ||
        typeof row.revision !== 'string' || row.path.startsWith('diff:') || (row.draft === row.content && row.external !== true)) continue
    drafts.set(row.path, { ...unloadedTab(row.path), content: row.content, draft: row.draft, revision: row.revision, external: row.external === true, dirty: true, loaded: true, draftSession: sessionId })
  }
  return drafts
}
function writeWorkspaceDrafts(sessionId: string, cwd: string, drafts: Map<string, Tab>) {
  localStorage.setItem(`dvw:drafts:${sessionId}:${cwd}`, JSON.stringify(
    [...drafts.values()].map(({ path, content, draft, revision, external }) => ({ path, content, draft, revision, external: external || undefined })),
  ))
}

type GitDiffMode = 'inline' | 'split'
const GIT_DIFF_MODE_KEY = 'dvw:git-diff-mode'
export type MarkdownDefaultView = 'preview' | 'source'
export const MARKDOWN_DEFAULT_VIEW_KEY = 'dvw:markdown-default-view'
export type DefaultBrowser = 'builtin' | 'system'
export const DEFAULT_BROWSER_KEY = 'dvw:default-browser'
/** One independent editor group: its own tabs, its own active tab. */
export interface EditorGroup { id: string; tabs: Tab[]; active?: string }

interface TreeProps {
  sessionId: string
  root: string
  path: string
  depth: number
  expanded: Set<string>
  showHidden: boolean
  selected?: string
  selectedPaths: ReadonlySet<string>
  selectedEntries: readonly FileEntry[]
  statuses: Map<string, string>
  onToggle(path: string): void
  onSelect(row: FileEntry, event: ReactMouseEvent<HTMLElement>): void
  onContextSelect(row: FileEntry, event: ReactMouseEvent<HTMLElement>): void
  onCreate(kind: 'file' | 'directory', directory: string): void
  onDelete(entries: readonly FileEntry[]): void
  onRename(oldPath: string, nextPath: string): Promise<void>
  onOpen(path: string): void
  onOpenSource(path: string): void
  onUpload(directory: string, files: FileList): void
  onAddToDsh(entries: readonly Pick<FileEntry, 'path' | 'kind'>[]): void
}
interface CreatingEntry { kind: 'file' | 'directory'; directory: string; value: string; error?: string }


export const DSH_CHAT_MIN_WIDTH = 440
export const DSH_CHAT_DEFAULT_WIDTH = 440
// Diff actions can be delivered by more than one retained workbench surface.
// Keep the short-lived guard on the target surface so separate sessions, tests,
// and presentation slots cannot suppress one another.
const pendingDshInserts = new WeakMap<HTMLElement, Map<string, number>>()
const PRIMARY_SIDE_MIN_WIDTH = 170

const FLOAT_HANDLES: readonly FloatGesture[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']

function viewportSize(): { width: number; height: number } {
  return { width: globalThis.innerWidth, height: globalThis.innerHeight }
}

/** Reserve the DSH title bar and macOS traffic lights in a floating window. */
function dshTitlebarHeight(): number {
  if (typeof document === 'undefined') return 48
  const value = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--dvw-titlebar-height'))
  return Number.isFinite(value) && value >= 0 ? value : 48
}

function persistFloatRect(rect: FloatRect): void {
  try { localStorage.setItem(FLOAT_RECT_KEY, JSON.stringify(rect)) } catch { /* Browser privacy settings may deny storage. */ }
}

function storedValue(key: string): string | null {
  try { return localStorage.getItem(key) } catch { return null }
}

/**
 * Debug adapters report absolute paths; tabs, the editor and the explorer all speak
 * workspace-relative ones. Paths outside the workspace are returned unchanged so the caller can
 * still report them instead of silently opening the wrong file.
 */
export function relativeToWorkspace(cwd: string | undefined, path: string): string {
  if (cwd === undefined || cwd === '') return path
  const target = path.replace(/\\/g, '/')
  const base = cwd.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
  if (!target.toLowerCase().startsWith(`${base}/`)) return path
  return target.slice(base.length + 1)
}

function readStoredModel(key: string): CommitModelSelection | undefined {
  const saved = storedValue(key)
  if (saved === null) return undefined
  try {
    const value: unknown = JSON.parse(saved)
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
    const { provider, model } = value as Record<string, unknown>
    return typeof provider === 'string' && provider.trim() !== '' && typeof model === 'string' && model.trim() !== ''
      ? { provider: provider.trim(), model: model.trim() }
      : undefined
  } catch { return undefined }
}

function persistFloatMax(max: boolean): void {
  try { localStorage.setItem(FLOAT_MAX_KEY, max ? '1' : '0') } catch { /* Browser privacy settings may deny storage. */ }
}

/** Preserve the preferred width; the current window supplies the effective maximum. */
export function clampChatWidth(width: number): number {
  if (!Number.isFinite(width)) return DSH_CHAT_DEFAULT_WIDTH
  return Math.max(DSH_CHAT_MIN_WIDTH, Math.round(width))
}

export { resizedPanelWidth } from './PanelResizer.tsx'

const SCM_SPLIT_KEY = 'dvw:scm-changes-fraction'

function ScmPanes({ split, stacked, hidden, children: [changes, graph] }: { split: boolean; stacked?: boolean; hidden?: boolean; children: [ReactNode, ReactNode] }) {
  const ref = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState(0)
  const [fraction, setFraction] = useState(() => {
    const saved = Number(storedValue(SCM_SPLIT_KEY))
    return saved > 0 && saved < 1 ? saved : 0.5
  })
  useEffect(() => {
    const panes = ref.current!
    const measure = () => setHeight(panes.clientHeight)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(panes)
    return () => observer.disconnect()
  }, [])

  const min = Math.min(124, Math.floor(height / 2))
  const max = height - Math.min(72, Math.floor(height / 2))
  const changesHeight = resizedPanelWidth(height * fraction, 0, 0, 1, min, max)
  const resize = (size: number) => {
    const next = size / height
    setFraction(next)
    try { localStorage.setItem(SCM_SPLIT_KEY, String(next)) } catch { /* Browser privacy settings may deny storage. */ }
  }

  const showDivider = !hidden && split && height > 0
  return <div ref={ref} className="dvw-scm-panes" hidden={hidden} data-split={split} data-stacked={stacked || undefined} style={showDivider ? { '--dvw-scm-changes-height': `${changesHeight}px` } as CSSProperties : undefined}>
    {changes}
    {showDivider && <PanelResizer className="dvw-scm-resizer" label="拖动调整更改和图表的高度" orientation="horizontal"
      size={changesHeight} min={min} max={max} defaultSize={resizedPanelWidth(height / 2, 0, 0, 1, min, max)} direction={1} onResize={resize}/>}
    {graph}
  </div>
}

/** Read the saved Markdown default without depending on browser storage during unit tests. */
export function markdownDefaultView():MarkdownDefaultView{try{return localStorage.getItem(MARKDOWN_DEFAULT_VIEW_KEY)==='source'?'source':'preview'}catch{return 'preview'}}

function unloadedTab(path:string):Tab{return {instance:Symbol(path),path,content:'',draft:'',revision:'',size:0,binary:false,tooLarge:false,dirty:false,loaded:false,preview:/\.md$/i.test(path)?markdownDefaultView()==='preview':undefined}}
function editorModelUri(workspaceRoot:string,path:string):string{return isRemoteFileUri(path)?path:projectModelPath(workspaceRoot,path)}

/** A read that never answers used to leave the tab spinning forever with no message. */
function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} 超过 ${Math.round(ms / 1000)} 秒没有响应；请检查 DSH 宿主是否仍在运行`)), ms)
    promise.then(value => { clearTimeout(timer); resolve(value) }, error => { clearTimeout(timer); reject(error) })
  })
}

function WorkbenchTitlebar({ name }: { name?: string }) {
  return <div className="dvw-titlebar"><strong>DSH Workbench</strong>{name !== undefined && <span>{name}</span>}</div>
}

/** Chrome for the floating layout: drag anywhere except the actions, double-click to toggle real fullscreen. */
function FloatBar({ name, fullscreen, onPointerDown, onToggleFullscreen, onClose }: { name?: string; fullscreen: boolean; onPointerDown(event: React.PointerEvent): void; onToggleFullscreen(): void; onClose(): void }) {
  return <div className="dvw-floatbar" data-dvw-floatbar="" onPointerDown={onPointerDown} onDoubleClick={onToggleFullscreen}>
    <span className="dvw-floatbar-mark"><DshMark size={16}/></span>
    <strong>DSH Workbench</strong>
    {name !== undefined && name !== '' && <span className="dvw-floatbar-name">{name}</span>}
    <div className="dvw-floatbar-actions" onPointerDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}>
      <button type="button" className="dvw-icon" title={fullscreen?'退出全屏 (Esc)':'进入全屏'} aria-label={fullscreen?'退出全屏':'进入全屏'} aria-pressed={fullscreen} onClick={onToggleFullscreen}><Icon name={fullscreen?'screen-normal':'screen-full'}/></button>
      <button type="button" className="dvw-icon" title="返回 DSH" aria-label="返回 DSH" onClick={onClose}><Icon name="close"/></button>
    </div>
  </div>
}

/** Restore tab headers without reading their file contents. */
export function restoreTabPaths(paths:string[]):Tab[]{return [...new Set(paths)].map(unloadedTab)}

/** Return whether file changes require reloading one visible directory. */
export function directoryAffected(directory:string,changedPaths:string[]):boolean{return changedPaths.some(changed=>{const normalized=changed.replace(/\\/g,'/');const parent=normalized.includes('/')?normalized.slice(0,normalized.lastIndexOf('/')):'';return normalized===directory||parent===directory})}

/** Return the basename shown in a tab while preserving its full internal path. */
export function tabLabel(tab:Pick<Tab,'path'|'title'|'diffSourcePath'>):string{const path=tab.title??tab.diffSourcePath??tab.path.replace(/^diff:/,'');return path.split(/[\\/]/).at(-1)??path}

const ACTIVITY_VIEW_IDS = ['explorer','search','git','ssh','debug','terminal','chat'] as const
const ACTIVITY_FIXED_IDS = ['workspaces', 'native-sidebar'] as const
const ACTIVITY_BOTTOM_IDS = ['home','settings'] as const
const ACTIVITY_IDS = [...ACTIVITY_FIXED_IDS, ...ACTIVITY_VIEW_IDS, ...ACTIVITY_BOTTOM_IDS] as const
function readActivityJSON(key: string): unknown { try { return JSON.parse(localStorage.getItem(key) ?? '[]') } catch { return [] } }
function readActivityOrder(): string[] {
  try {
    const stored = localStorage.getItem('dvw:activity-order-v2')
    if (stored !== null) {
      const value = JSON.parse(stored)
      const saved = Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string' && (ACTIVITY_IDS as readonly string[]).includes(id)) : []
      return normalizeActivityLayout(saved, ACTIVITY_FIXED_IDS, ACTIVITY_VIEW_IDS, ACTIVITY_BOTTOM_IDS)
    }
  } catch {}
  const legacy = normalizeActivityOrder(readActivityJSON('dvw:activity-order'), ACTIVITY_VIEW_IDS)
  return normalizeActivityLayout([...ACTIVITY_FIXED_IDS, ...legacy, ...ACTIVITY_BOTTOM_IDS], ACTIVITY_FIXED_IDS, ACTIVITY_VIEW_IDS, ACTIVITY_BOTTOM_IDS)
}

/** Return the horizontal scroll offset that keeps an active tab inside the tab strip. */
export function tabScrollLeft(scrollLeft:number,viewport:{left:number;right:number},tab:{left:number;right:number}):number{
  if(tab.left<viewport.left)return scrollLeft-(viewport.left-tab.left)
  if(tab.right>viewport.right)return scrollLeft+(tab.right-viewport.right)
  return scrollLeft
}

/** Invoke `fn` at most once per `ms` after the latest call, always running the freshest callback. */
function useDebouncedCallback(fn: () => void, ms: number): () => void {
  const fnRef = useRef(fn); fnRef.current = fn
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  return useCallback(() => { clearTimeout(timer.current); timer.current = setTimeout(() => fnRef.current(), ms) }, [ms])
}

function useDshDarkTheme(): boolean {
  const read = () => document.body.hasAttribute('data-ds-dark-theme')
  const [dark, setDark] = useState(read)
  useEffect(() => { const observer = new MutationObserver(() => setDark(read())); observer.observe(document.body, { attributes: true, attributeFilter: ['data-ds-dark-theme'] }); return () => observer.disconnect() }, [])
  return dark
}

/** Workspace-relative directory that would contain `path`. */
export function parentPath(path: string): string { return path.split('/').slice(0, -1).join('/') }

/** Keep an in-flight tab read scoped to the pane that requested it. */
function tabLoadKey(groupId: string, path: string): string { return `${groupId}\0${path}` }

/** Absolute path for an Explorer entry, matching the separator the workspace root already uses. */
export function absoluteEntryPath(root: string, path: string): string {
  const base = root.replace(/[\\/]+$/, '')
  if (path === '') return base
  const separator = base.includes('\\') && !base.includes('/') ? '\\' : '/'
  return `${base}${separator}${path.split('/').join(separator)}`
}

/** Destination path when moving an entry into `directory`. */
export function movedPath(path: string, directory: string): string { return createdEntryPath(directory, path.split('/').at(-1) ?? path) }

/** Reject moves into the same folder, into the entry itself, or into its descendants. */
export function canMoveTo(path: string, directory: string): boolean { return parentPath(path) !== directory && directory !== path && !directory.startsWith(`${path}/`) }

/** Chromium `DownloadURL` payload that lets a file be dropped onto the desktop or another app. */
export function downloadUrlData(sessionId: string, path: string, origin: string): string {
  const name = path.split('/').at(-1) ?? path
  return `application/octet-stream:${name}:${origin}/dsh-vscode/download?${new URLSearchParams({ sessionId, path })}`
}

const ENTRY_DRAG_TYPE = 'application/x-dvw-entry'
const DRAG_EXPAND_DELAY = 500
// Only one Explorer drag can be active; dragover cannot read dataTransfer payloads, so keep the entry here.
let draggedEntry: FileEntry | undefined
const TAB_DRAG_TYPE = 'application/x-dvw-tab'
const CONVERSATION_DRAG_TYPE = 'application/x-dvw-conversation'
function startConversationDrag(event: DragEvent | globalThis.DragEvent) {
  if (event.target instanceof Element && event.target.closest('.dvw-tab-close')) {
    event.preventDefault()
    return
  }
  if (event.dataTransfer === null) return
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData(CONVERSATION_DRAG_TYPE, 'conversation')
  document.body.setAttribute('data-dvw-editor-dragging', '')
}
function endConversationDrag() { document.body.removeAttribute('data-dvw-editor-dragging') }
function isConversationDrag(event: DragEvent) { return event.dataTransfer.types.includes(CONVERSATION_DRAG_TYPE) }
/** An already-open tab being dragged, with the group it currently lives in. */
let draggedTab: { group: string; path: string } | undefined
function startTabDrag(event: DragEvent, group: string, tab: Tab) {
  // The close button lives inside the draggable tab. Without this, a click that moves by a pixel
  // starts a drag and the click never fires, so closing a tab "sometimes" needed several tries.
  if (event.target instanceof Element && event.target.closest('.dvw-tab-close') !== null) { event.preventDefault(); return }
  draggedTab = { group, path: tab.path }
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData(TAB_DRAG_TYPE, tab.path)
  event.dataTransfer.setData('text/plain', tab.path)
}
function endTabDrag() { draggedTab = undefined }
let moveTarget: HTMLElement | undefined
let expandTimer: ReturnType<typeof setTimeout> | undefined

function clearMoveTarget() { clearTimeout(expandTimer); expandTimer = undefined; moveTarget?.removeAttribute('data-dvw-move-target'); moveTarget = undefined }
function markMoveTarget(element: HTMLElement | null | undefined, expand?: () => void) {
  if (element === moveTarget) return
  clearMoveTarget()
  if (!element) return
  moveTarget = element; element.dataset.dvwMoveTarget = 'true'
  if (expand) expandTimer = setTimeout(expand, DRAG_EXPAND_DELAY)
}
function startEntryDrag(event: DragEvent, sessionId: string, entry: FileEntry) {
  draggedEntry = entry
  event.dataTransfer.effectAllowed = 'copyMove'
  event.dataTransfer.setData(ENTRY_DRAG_TYPE, entry.path)
  event.dataTransfer.setData('text/plain', entry.path)
  if (entry.kind === 'file') event.dataTransfer.setData('DownloadURL', downloadUrlData(sessionId, entry.path, location.origin))
}
function endEntryDrag() { draggedEntry = undefined; clearMoveTarget() }
/** Accept an Explorer drag over `element` when the entry may move into `directory`; returns false for non-Explorer drags. */
function entryDragOver(event: DragEvent, directory: string, element: HTMLElement | null | undefined, expand?: () => void): boolean {
  if (draggedEntry === undefined) return false
  event.stopPropagation()
  if (!canMoveTo(draggedEntry.path, directory)) { clearMoveTarget(); event.dataTransfer.dropEffect = 'none'; return true }
  event.preventDefault(); event.dataTransfer.dropEffect = 'move'; markMoveTarget(element, expand)
  return true
}
async function dropEntry(event: DragEvent, onRename: TreeProps['onRename'], directory: string) {
  const entry = draggedEntry
  if (entry === undefined) return
  event.preventDefault(); event.stopPropagation(); endEntryDrag()
  if (!canMoveTo(entry.path, directory)) return
  const nextPath = movedPath(entry.path, directory)
  try { await onRename(entry.path, nextPath) } catch (error) { alert(error instanceof Error ? error.message : String(error)) }
}

/** Visible paths in render order, including rows from expanded descendant trees. */
function visibleTreePaths(tree: Element | null | undefined): string[] {
  if (!tree) return []
  return [...tree.querySelectorAll<HTMLElement>('[data-tree-path]')]
    .map(row => row.dataset.treePath)
    .filter((path): path is string => path !== undefined && path !== '')
}

/** Match the official workspace browser's dot-prefixed hidden names, including ancestors. */
function hiddenTreePath(path: string): boolean { return path.split('/').some(name => name.startsWith('.')) }

/** Rebuild entry metadata from rendered rows for selection-wide context actions. */
function visibleTreeEntries(tree: Element | null | undefined): FileEntry[] {
  if (!tree) return []
  return [...tree.querySelectorAll<HTMLElement>('[data-tree-path][data-tree-kind]')].flatMap(row => {
    const path = row.dataset.treePath
    const kind = row.dataset.treeKind
    if (path === undefined || (kind !== 'file' && kind !== 'directory')) return []
    return [{ path, kind, name: row.dataset.treeName ?? path.split('/').at(-1) ?? path }]
  })
}

function Tree({ sessionId, root, path, depth, expanded, showHidden, selected, selectedPaths, selectedEntries, statuses, onToggle, onSelect, onContextSelect, onCreate, onDelete, onRename, onOpen, onOpenSource, onUpload, onAddToDsh, creating, onCreatingChange, onCreatingCancel, onCreatingSubmit }: TreeProps & { creating?: CreatingEntry; onCreatingChange(value: string): void; onCreatingCancel(): void; onCreatingSubmit(): void }) {
  const [rows, setRows] = useState<FileEntry[]>([]); const [error, setError] = useState<string>(); const [dropTarget, setDropTarget] = useState(false); const [context, setContext] = useState<{ entry: FileEntry; x: number; y: number }>(); const [renaming, setRenaming] = useState<{ path: string; value: string }>()
  useEffect(() => { setContext(undefined); setRenaming(undefined) }, [showHidden])
  const listing = useRef<AbortController>(undefined)
  const load = useCallback(() => {
    listing.current?.abort()
    const controller = listing.current = new AbortController()
    void api<FileEntry[]>('fs.list', { sessionId, path }, controller.signal)
      .then(value => { if (!controller.signal.aborted) { setRows(value); setError(undefined) } })
      .catch(error => { if (!controller.signal.aborted) setError(String(error)) })
  }, [sessionId, path])
  useEffect(() => () => listing.current?.abort(), [load])
  // The socket reconnected, so anything that changed while it was down has to be re-read.
  useEffect(() => {
    const reload = () => load()
    window.addEventListener('dvw-files-reload', reload)
    return () => window.removeEventListener('dvw-files-reload', reload)
  }, [load])
  useEffect(load, [load])
  useEffect(() => {
    const handler = (event:Event) => { const paths=(event as CustomEvent<string[]>).detail; if(!Array.isArray(paths)||directoryAffected(path,paths))load() }; window.addEventListener('dvw-files-changed', handler); return () => window.removeEventListener('dvw-files-changed', handler)
  }, [load])
  useEffect(() => { if (context === undefined) return; const close = () => setContext(undefined); const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') close() }; window.addEventListener('pointerdown', close); window.addEventListener('keydown', escape); return () => { window.removeEventListener('pointerdown', close); window.removeEventListener('keydown', escape) } }, [context])
  const rename = async (entry: FileEntry) => {
    const value = renaming?.path === entry.path ? renaming.value.trim() : ''
    setRenaming(undefined)
    if (!value || value === entry.name) return
    if (value === '.' || value === '..' || value.includes('/')) {
      alert('请输入有效的文件或文件夹名称。')
      return
    }
    try { await onRename(entry.path, renamedPath(entry.path, value)) }
    catch (error) { alert(error instanceof Error ? error.message : String(error)) }
  }
  const entryDirectory = (row: FileEntry) => row.kind === 'directory' ? row.path : parentPath(row.path)
  // A folder highlights its whole block like VS Code; a file targets its parent folder's block (or the tree root).
  const entryTarget = (event: DragEvent, row: FileEntry) => { const entry = (event.currentTarget as HTMLElement).parentElement; return row.kind === 'directory' ? entry : entry?.parentElement?.closest<HTMLElement>('.dvw-tree-entry,.dvw-tree') }
  const drop = (event: DragEvent, directory: string) => { event.preventDefault(); event.stopPropagation(); setDropTarget(false); if (event.dataTransfer.files.length > 0) onUpload(directory, event.dataTransfer.files) }
  return <>{error && <div className="dvw-error">{error}</div>}{creating?.directory === path && <><div className="dvw-tree-row dvw-tree-create-row" style={{ paddingLeft: 6 + depth * 13 }}><span className="dvw-chevron"/><Icon name={creating.kind === 'directory' ? 'folder' : 'new-file'} className={`dvw-file-icon ${creating.kind === 'directory' ? 'folder' : ''}`}/><input className="dvw-tree-create-input" value={creating.value} autoFocus aria-label={creating.kind === 'directory' ? '新建文件夹名称' : '新建文件名称'} aria-invalid={creating.error !== undefined} placeholder={creating.kind === 'directory' ? '文件夹名称' : '文件名称'} onChange={event => onCreatingChange(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); onCreatingSubmit() } if (event.key === 'Escape') { event.preventDefault(); onCreatingCancel() } }} onBlur={onCreatingCancel}/></div>{creating.error && <div className="dvw-tree-create-error" style={{ paddingLeft: 42 + depth * 13 }}>{creating.error}</div>}</>}{rows.filter(row => showHidden || !row.name.startsWith('.')).map(row => <div className="dvw-tree-entry" key={row.path}>
    <div className="dvw-tree-row" role="treeitem" aria-selected={selectedPaths.size > 0 ? selectedPaths.has(row.path) : selected === row.path} data-tree-path={row.path} data-tree-kind={row.kind} data-tree-name={row.name} data-dvw-upload-directory={row.kind === 'directory' ? row.path : undefined} data-selected={(selectedPaths.size > 0 ? selectedPaths.has(row.path) : selected === row.path) || undefined} data-drop-target={dropTarget && row.kind === 'directory'} style={{ paddingLeft: 6 + depth * 13 }} onClick={event => onSelect(row, event)} onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); onContextSelect(row, event); setContext({ entry: row, x: event.clientX, y: event.clientY }) }} draggable={renaming?.path !== row.path} onDragStart={event => startEntryDrag(event, sessionId, row)} onDragEnd={endEntryDrag} onDragEnter={event => { if (entryDragOver(event, entryDirectory(row), entryTarget(event, row), row.kind === 'directory' && !expanded.has(row.path) ? () => onToggle(row.path) : undefined)) return; if (row.kind === 'directory' && event.dataTransfer.types.includes('Files')) { event.preventDefault(); event.stopPropagation(); setDropTarget(true) } }} onDragOver={event => { if (entryDragOver(event, entryDirectory(row), entryTarget(event, row))) return; if (row.kind === 'directory' && event.dataTransfer.types.includes('Files')) { event.preventDefault(); event.stopPropagation(); setDropTarget(true) } }} onDragLeave={() => setDropTarget(false)} onDrop={event => { if (draggedEntry !== undefined) { void dropEntry(event, onRename, entryDirectory(row)); return } if (row.kind === 'directory') drop(event, row.path) }}>
      <span className="dvw-chevron">{row.kind === 'directory' && <Icon name={expanded.has(row.path) ? 'chevron-down' : 'chevron-right'}/>}</span><FileIcon name={row.name} directory={row.kind === 'directory'} expanded={expanded.has(row.path)}/>{renaming?.path === row.path ? <input className="dvw-tree-rename" value={renaming.value} autoFocus onClick={event => event.stopPropagation()} onChange={event => setRenaming({ path: row.path, value: event.target.value })} onKeyDown={event => { if (event.key === 'Enter') void rename(row); if (event.key === 'Escape') setRenaming(undefined) }} onBlur={() => setRenaming(undefined)}/> : <span className="dvw-tree-name">{row.name}</span>}{row.kind === 'file' && statuses.has(row.path) && <span className="dvw-tree-status" data-status={statuses.get(row.path)}>{statuses.get(row.path)}</span>}
    </div>
    {row.kind === 'directory' && expanded.has(row.path) && <Tree {...{ sessionId, root, path: row.path, depth: depth + 1, expanded, showHidden, selected, selectedPaths, selectedEntries, statuses, onToggle, onSelect, onContextSelect, onCreate, onDelete, onRename, onOpen, onOpenSource, onUpload, onAddToDsh, creating, onCreatingChange, onCreatingCancel, onCreatingSubmit }} />}
  </div>)}{context && (() => {
    const selectedForContext = selectedPaths.has(context.entry.path)
    const paths = selectedForContext && selectedPaths.size > 0 ? [...selectedPaths] : [context.entry.path]
    const contextEntries = selectedForContext ? selectedEntries : [context.entry]
    const deleteCount = outermostTreeEntries(contextEntries).length
    const single = paths.length === 1
    return <div className="dvw-context-menu" role="menu" style={{ left: context.x, top: context.y }} onPointerDown={event => event.stopPropagation()}>
      <button role="menuitem" onClick={() => { onCreate('file', entryDirectory(context.entry)); setContext(undefined) }}><Icon name="new-file"/>新建文件</button>
      <button role="menuitem" onClick={() => { onCreate('directory', entryDirectory(context.entry)); setContext(undefined) }}><Icon name="new-folder"/>新建文件夹</button>
      <div className="dvw-menu-separator" role="separator"/>
      <button role="menuitem" onClick={() => { onAddToDsh(contextEntries); setContext(undefined) }}>
        <DshMark size={14}/>{single ? '添加到 DSH 对话' : `将 ${contextEntries.length} 个${contextEntries.every(entry => entry.kind === 'file') ? '文件' : '项目'}添加到 DSH 对话`}<kbd>{ADD_TO_DSH_SHORTCUT}</kbd>
      </button>
      <button role="menuitem" onClick={() => { void copyText(paths.join('\n')); setContext(undefined) }}><Icon name="copy"/>复制{single ? '相对路径' : ` ${paths.length} 个相对路径`}</button>
      <button role="menuitem" onClick={() => { void copyText(paths.map(path => absoluteEntryPath(root, path)).join('\n')); setContext(undefined) }}><Icon name="copy"/>复制{single ? '绝对路径' : ` ${paths.length} 个绝对路径`}</button>
      {single && context.entry.kind === 'file' && /\.html?$/i.test(context.entry.path) && <button role="menuitem" onClick={() => {
        onOpenSource(context.entry.path)
        setContext(undefined)
      }}><Icon name="code"/>打开 HTML 源码</button>}
      {single && <button role="menuitem" onClick={() => { void openExternal(sessionId, context.entry.path).catch(error => alert(error instanceof Error ? error.message : String(error))); setContext(undefined) }}><Icon name="link-external"/>用默认应用打开</button>}
      {single && <button role="menuitem" onClick={() => { void openExternal(sessionId, context.entry.path, { reveal: true }).catch(error => alert(error instanceof Error ? error.message : String(error))); setContext(undefined) }}><Icon name="folder-opened"/>显示文件位置</button>}
      {single && <button role="menuitem" onClick={() => { setRenaming({ path: context.entry.path, value: context.entry.name }); setContext(undefined) }}><Icon name="edit"/>重命名</button>}
      <button className="dvw-context-delete" role="menuitem" onClick={() => { onDelete(contextEntries); setContext(undefined) }}><Icon name="trash"/>删除{selectedForContext && deleteCount > 1 ? ` ${deleteCount} 个项目` : ''}</button>
    </div>
  })()}</>
}

function Explorer(props: { onRename: TreeProps['onRename']; sessionId: string; cwd?: string; selected?: string; onOpen(path: string): void; onOpenSource(path: string): void; onAddToDsh(entries: readonly Pick<FileEntry, 'path' | 'kind'>[]): void }) {
  // The row the user last clicked, which the Explorer shortcut adds to the DSH chat.
  const lastEntry = useRef<{ path: string; directory: boolean }>(undefined)
  // Like DSH's workspace directory browser, this client-side filter resets on each open.
  const [showHidden, setShowHidden] = useState(false)
  const [expanded, setExpanded] = useState<Set<string>>(new Set()); const [statuses, setStatuses] = useState<Map<string, string>>(new Map()); const [dropTarget, setDropTarget] = useState(false); const [selectedDirectory, setSelectedDirectory] = useState(''); const [creating, setCreating] = useState<CreatingEntry>(); const picker = useRef<HTMLInputElement>(null)
  const [selection, setSelection] = useState<TreeSelection>({ selected: new Set() })
  const [selectionEntries, setSelectionEntries] = useState<Map<string, FileEntry>>(new Map())
  const [pendingDelete, setPendingDelete] = useState<FileEntry[]>()
  const [context, setContext] = useState<{ x: number; y: number }>()
  useEffect(() => {
    if (context === undefined) return
    const close = () => setContext(undefined)
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') close() }
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', escape)
    return () => { window.removeEventListener('pointerdown', close); window.removeEventListener('keydown', escape) }
  }, [context])
  // A saved tree can hold dozens of directories; expanding them all at once starts that many
  // directory reads before anything is on screen. Replay them shallowest-first, two at a time.
  const restoreTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const restoreQueue = useRef<string[][]>([])
  const lastUserToggle = useRef<number>(undefined)
  useEffect(() => {
    if (!props.cwd) return
    clearTimeout(restoreTimer.current)
    let saved: string[] = []
    try { saved = JSON.parse(localStorage.getItem(`dvw:tree:${props.cwd}`) ?? '[]') as string[] } catch { saved = [] }
    const batches = splitRestore(saved)
    setExpanded(new Set(batches[0] ?? []))
    restoreQueue.current = batches.slice(1)
    const step = () => {
      const next = restoreQueue.current[0]
      if (next === undefined) return
      if (shouldPauseRestore(lastUserToggle.current, Date.now())) {
        restoreTimer.current = setTimeout(step, RESTORE_STEP_MS)
        return
      }
      restoreQueue.current.shift()
      setExpanded(current => new Set([...current, ...next]))
      restoreTimer.current = setTimeout(step, RESTORE_STEP_MS)
    }
    restoreTimer.current = setTimeout(step, RESTORE_STEP_MS)
    return () => clearTimeout(restoreTimer.current)
  }, [props.cwd])
  useEffect(() => { if (props.cwd) localStorage.setItem(`dvw:tree:${props.cwd}`, JSON.stringify([...expanded])) }, [props.cwd, expanded])
  // The host only watches what the user can see; this is that set, minus the root it always keeps.
  useEffect(() => {
    setWatchExpanded(['', ...[...expanded].filter(path => showHidden || !hiddenTreePath(path))])
    window.dispatchEvent(new CustomEvent('dvw-watch-paths'))
  }, [expanded, props.cwd, showHidden])
  useEffect(() => {
    if (showHidden || ![...selectionEntries.keys(), selectedDirectory, creating?.directory ?? ''].some(hiddenTreePath)) return
    const visiblePath = (path: string | undefined) => path !== undefined && !hiddenTreePath(path) ? path : undefined
    setSelection(current => ({
      selected: new Set([...current.selected].filter(path => !hiddenTreePath(path))),
      anchor: visiblePath(current.anchor),
      focus: visiblePath(current.focus),
    }))
    setSelectionEntries(current => new Map([...current].filter(([path]) => !hiddenTreePath(path))))
    setSelectedDirectory(current => hiddenTreePath(current) ? '' : current)
    if (lastEntry.current !== undefined && hiddenTreePath(lastEntry.current.path)) lastEntry.current = undefined
    if (creating !== undefined && hiddenTreePath(creating.directory)) setCreating(undefined)
  }, [showHidden, selectionEntries, selectedDirectory, creating])
  useEffect(() => {
    setSelection({ selected: new Set() })
    setSelectionEntries(new Map())
    setSelectedDirectory('')
    setPendingDelete(undefined)
    setContext(undefined)
    lastEntry.current = undefined
  }, [props.cwd])
  useEffect(() => {
    if (pendingDelete === undefined) return
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setPendingDelete(undefined) }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [pendingDelete])
  const refreshStatus = useCallback(() => {
    void api<GitStatus>('git.status', { sessionId: props.sessionId })
      .then(status => setStatuses(new Map(status.changes.map(change => [change.path, gitStatusCode(change)]))))
      .catch(() => setStatuses(new Map()))
  }, [props.sessionId])
  const refreshStatusDebounced = useDebouncedCallback(refreshStatus, 500)
  useEffect(() => {
    window.addEventListener('dvw-git-index-changed', refreshStatus)
    return () => window.removeEventListener('dvw-git-index-changed', refreshStatus)
  }, [refreshStatus])
  useEffect(() => { refreshStatus(); const handler = () => refreshStatusDebounced(); window.addEventListener('dvw-files-changed', handler); return () => window.removeEventListener('dvw-files-changed', handler) }, [refreshStatus, refreshStatusDebounced])
  const startCreating = (kind: 'file' | 'directory', directory = selectedDirectory) => {
    setContext(undefined)
    setSelectedDirectory(directory)
    if (directory) setExpanded(current => new Set(current).add(directory))
    setCreating({ kind, directory, value: '' })
  }
  const submitCreating = async () => {
    if (creating === undefined) return
    const value = creating.value.trim()
    if (value === '') { setCreating(current => current && ({ ...current, error: '请输入名称' })); return }
    const path = createdEntryPath(creating.directory, value)
    try {
      await api('fs.create', { sessionId: props.sessionId, path, kind: creating.kind })
      const created = path
      setCreating(undefined)
      setSelectedDirectory(creating.kind === 'directory' ? created : creating.directory)
      setSelection({ selected: new Set([created]), anchor: created, focus: created })
      setSelectionEntries(new Map([[created, { path: created, name: value, kind: creating.kind }]]))
      lastEntry.current = { path: created, directory: creating.kind === 'directory' }
      window.dispatchEvent(new Event('dvw-files-changed'))
    } catch (error) {
      setCreating(current => current && ({ ...current, error: error instanceof Error ? error.message : String(error) }))
    }
  }
  const upload = useCallback(async (directory: string, files: FileList) => { try { await Promise.all([...files].map(async file => { const query = new URLSearchParams({ sessionId: props.sessionId, directory, name: file.name }); const response = await fetch(`/dsh-vscode/upload?${query}`, { method: 'POST', headers: { 'content-type': file.type || 'application/octet-stream' }, body: file }); await readApiResponse(response, 'upload') })); window.dispatchEvent(new Event('dvw-files-changed')) } catch (error) { alert(error instanceof Error ? error.message : String(error)) } }, [props.sessionId])
  useEffect(() => {
    let activeTarget: HTMLElement | undefined
    const filesDragged = (event: globalThis.DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes('Files')
    const targetDirectory = (event: globalThis.DragEvent) => event.target instanceof Element ? event.target.closest<HTMLElement>('[data-dvw-upload-directory]') : null
    const clearTarget = () => { activeTarget?.removeAttribute('data-dvw-native-drop-target'); activeTarget = undefined }
    const intercept = (event: globalThis.DragEvent) => {
      if (!filesDragged(event)) return
      const target = targetDirectory(event)
      if (!target) return
      event.preventDefault()
      event.stopImmediatePropagation()
      if (event.type === 'dragleave') { if (!(event.relatedTarget instanceof Node && target.contains(event.relatedTarget))) clearTarget(); return }
      clearTarget(); activeTarget = target; target.dataset.dvwNativeDropTarget = 'true'
      if (event.type === 'drop' && event.dataTransfer?.files.length) {
        const files = event.dataTransfer.files
        clearTarget()
        window.dispatchEvent(new CustomEvent('dvw-upload-files', { detail: { directory: target.dataset.dvwUploadDirectory ?? '', files } }))
      }
    }
    document.addEventListener('dragenter', intercept, true)
    document.addEventListener('dragover', intercept, true)
    document.addEventListener('dragleave', intercept, true)
    document.addEventListener('drop', intercept, true)
    const uploadFiles = (event: Event) => { const detail = (event as CustomEvent<{ directory: string; files: FileList }>).detail; if (detail?.files?.length) void upload(detail.directory, detail.files) }
    window.addEventListener('dvw-upload-files', uploadFiles)
    return () => { clearTarget(); document.removeEventListener('dragenter', intercept, true); document.removeEventListener('dragover', intercept, true); document.removeEventListener('dragleave', intercept, true); document.removeEventListener('drop', intercept, true); window.removeEventListener('dvw-upload-files', uploadFiles) }
  }, [upload])
  const drop = (event: DragEvent) => { event.preventDefault(); setDropTarget(false); if (event.dataTransfer.files.length > 0) void upload('', event.dataTransfer.files) }
  const destination = uploadDestination(selectedDirectory)
  const treeDrag = (event: DragEvent) => { if (entryDragOver(event, '', event.currentTarget as HTMLElement)) return; if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); event.stopPropagation(); setDropTarget(true) } }
  const applyTreeSelection = (next: TreeSelection, entries: readonly FileEntry[]) => {
    const known = new Map(selectionEntries)
    for (const entry of entries) if (next.selected.has(entry.path)) known.set(entry.path, entry)
    for (const path of known.keys()) if (!next.selected.has(path)) known.delete(path)
    setSelection(next)
    setSelectionEntries(known)
  }
  const selectRow = (row: FileEntry, event: ReactMouseEvent<HTMLElement>) => {
    const tree = event.currentTarget.closest<HTMLElement>('.dvw-tree')
    const visible = visibleTreePaths(tree)
    const next = selectTreePath(selection, visible, row.path, {
      toggle: event.ctrlKey || event.metaKey,
      extend: event.shiftKey,
    })
    applyTreeSelection(next, visibleTreeEntries(tree))
    lastEntry.current = { path: row.path, directory: row.kind === 'directory' }
    if (row.kind === 'directory') setSelectedDirectory(row.path)
    tree?.focus({ preventScroll: true })

    if (event.ctrlKey || event.metaKey || event.shiftKey) return
    if (row.kind === 'directory') setExpanded(current => {
      const expandedPaths = new Set(current)
      if (expandedPaths.has(row.path)) expandedPaths.delete(row.path)
      else expandedPaths.add(row.path)
      return expandedPaths
    })
    else props.onOpen(row.path)
  }
  const contextSelectRow = (row: FileEntry, event: ReactMouseEvent<HTMLElement>) => {
    setContext(undefined)
    const tree = event.currentTarget.closest<HTMLElement>('.dvw-tree')
    if (!selection.selected.has(row.path)) {
      const next = selectTreePath(selection, visibleTreePaths(tree), row.path)
      applyTreeSelection(next, visibleTreeEntries(tree))
    }
    lastEntry.current = { path: row.path, directory: row.kind === 'directory' }
    if (row.kind === 'directory') setSelectedDirectory(row.path)
    tree?.focus({ preventScroll: true })
  }
  const selectedEntries = [...selectionEntries.values()].filter(entry => selection.selected.has(entry.path))
  const requestDelete = (entries: readonly FileEntry[]) => {
    const next = outermostTreeEntries(entries)
    if (next.length > 0) setPendingDelete(next)
  }
  const renameEntry = async (oldPath: string, nextPath: string) => {
    await props.onRename(oldPath, nextPath)
    const remap = (path: string) => remapPath(path, oldPath, nextPath)
    setExpanded(current => new Set([...current].map(remap)))
    restoreQueue.current = restoreQueue.current.map(batch => batch.map(remap))
    setSelection(current => remapTreeSelectionPaths(current, oldPath, nextPath))
    setSelectionEntries(current => new Map([...current].map(([path, entry]) => {
      if (path !== oldPath && !path.startsWith(`${oldPath}/`)) return [path, entry]
      const mapped = remap(path)
      return [mapped, { ...entry, path: mapped, name: mapped.split('/').at(-1) ?? entry.name }]
    })))
    setSelectedDirectory(current => remap(current))
    if (lastEntry.current !== undefined) lastEntry.current = { ...lastEntry.current, path: remap(lastEntry.current.path) }
  }
  const remove = async () => {
    if (pendingDelete === undefined || pendingDelete.length === 0) return
    const entries = pendingDelete
    setPendingDelete(undefined)
    const failed: Array<{ entry: FileEntry; message: string }> = []
    for (const entry of entries) {
      try { await api('fs.delete', { sessionId: props.sessionId, path: entry.path }) }
      catch (error) { failed.push({ entry, message: error instanceof Error ? error.message : String(error) }) }
    }
    const failedPaths = new Set(failed.map(item => item.entry.path))
    setSelection({ selected: failedPaths, anchor: failed[0]?.entry.path, focus: failed.at(-1)?.entry.path })
    setSelectionEntries(new Map(failed.map(item => [item.entry.path, item.entry])))
    lastEntry.current = undefined
    window.dispatchEvent(new Event('dvw-files-changed'))
    if (failed.length > 0) alert(failed.map(item => `${item.entry.path}: ${item.message}`).join('\n'))
  }
  const treeKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.target instanceof Element && event.target.closest('input,textarea,[contenteditable=true]')) return
    const tree = event.currentTarget
    const visible = visibleTreePaths(tree)
    const entries = visibleTreeEntries(tree)
    const command = event.ctrlKey || event.metaKey

    if (command && event.key.toLowerCase() === 'a') {
      event.preventDefault()
      applyTreeSelection(selectAllTreePaths(visible), entries)
      return
    }
    if (command && event.key.toLowerCase() === 'c' && selection.selected.size > 0) {
      event.preventDefault()
      void copyText([...selection.selected].join('\n'))
      return
    }
    if ((event.key === 'Delete' || event.key === 'Backspace') && selectedEntries.length > 0) {
      event.preventDefault()
      requestDelete(selectedEntries)
      return
    }
    if (event.key === 'Escape' && selection.selected.size > 0) {
      event.preventDefault()
      applyTreeSelection({ selected: new Set() }, [])
      return
    }
    if (event.key === 'Enter') {
      const targets = outermostTreeEntries(selectedEntries)
      if (targets.length !== 1) return
      event.preventDefault()
      const entry = targets[0]!
      if (entry.kind === 'directory') setExpanded(current => {
        const next = new Set(current)
        if (next.has(entry.path)) next.delete(entry.path)
        else next.add(entry.path)
        return next
      })
      else props.onOpen(entry.path)
      return
    }
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) && visible.length > 0) {
      const current = selection.focus ?? selection.anchor ?? [...selection.selected].at(-1)
      const currentIndex = current === undefined ? -1 : visible.indexOf(current)
      let targetIndex = currentIndex
      if (event.key === 'Home') targetIndex = 0
      else if (event.key === 'End') targetIndex = visible.length - 1
      else if (event.key === 'ArrowDown') targetIndex = currentIndex < 0 ? 0 : Math.min(visible.length - 1, currentIndex + 1)
      else if (event.key === 'ArrowUp') targetIndex = currentIndex < 0 ? visible.length - 1 : Math.max(0, currentIndex - 1)
      const target = visible[targetIndex]
      if (target !== undefined) {
        event.preventDefault()
        applyTreeSelection(
          selectTreePath(selection, visible, target, { extend: event.shiftKey, toggle: event.shiftKey && command }),
          entries,
        )
        const targetEntry = entries.find(entry => entry.path === target)
        if (targetEntry !== undefined) {
          lastEntry.current = { path: targetEntry.path, directory: targetEntry.kind === 'directory' }
          if (targetEntry.kind === 'directory') setSelectedDirectory(targetEntry.path)
          const targetRow = [...tree.querySelectorAll<HTMLElement>('[data-tree-path]')]
            .find(row => row.dataset.treePath === target)
          targetRow?.scrollIntoView({
            block: 'nearest',
            behavior: event.repeat || event.key === 'Home' || event.key === 'End' ? 'instant' : navigationScrollBehavior(),
          })
        }
      }
      return
    }
    if (isAddToDshShortcut(event.nativeEvent) && (selectedEntries.length > 0 || lastEntry.current !== undefined)) {
      event.preventDefault()
      if (selectedEntries.length > 0) props.onAddToDsh(selectedEntries)
      else if (lastEntry.current) props.onAddToDsh([{ path: lastEntry.current.path, kind: lastEntry.current.directory ? 'directory' : 'file' }])
    }
  }
  return <>
    <div className="dvw-side-head dvw-explorer-head"><strong title="资源管理器">资源管理器</strong><div className="dvw-toolbar"><input ref={picker} className="dvw-file-picker" type="file" accept="*/*" multiple onChange={event => { if (event.currentTarget.files) void upload(destination, event.currentTarget.files); event.currentTarget.value = '' }}/><button className="dvw-icon" title={`上传文件到 ${destination || '工作区根目录'}`} onClick={() => picker.current?.click()}><Icon name="cloud-upload"/></button><button className="dvw-icon" title="新建文件" onClick={() => startCreating('file')}><Icon name="new-file"/></button><button className="dvw-icon" title="新建文件夹" onClick={() => startCreating('directory')}><Icon name="new-folder"/></button><button type="button" className="dvw-icon" title="显示隐藏文件" aria-label="显示隐藏文件" aria-pressed={showHidden} onClick={() => setShowHidden(value => !value)}><Icon name={showHidden ? 'eye' : 'eye-closed'}/></button><button className="dvw-icon" title="刷新" onClick={() => { window.dispatchEvent(new Event('dvw-files-changed')) }}><Icon name="refresh"/></button></div></div>
    <div className="dvw-tree" role="tree" aria-multiselectable="true" tabIndex={0} title="Ctrl/⌘ 点击多选，Shift 点击连续选择" data-dvw-upload-directory="" data-drop-target={dropTarget} onContextMenu={event => {
      if (event.target instanceof Element && event.target.closest('input,.dvw-context-menu')) return
      event.preventDefault()
      setContext({ x: event.clientX, y: event.clientY })
    }} onKeyDown={treeKeyDown} onDragEnter={treeDrag} onDragOver={treeDrag} onDragLeave={event => { setDropTarget(false); if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) clearMoveTarget() }} onDrop={event => { if (draggedEntry !== undefined) { void dropEntry(event, renameEntry, ''); return } drop(event) }}>
      <Tree sessionId={props.sessionId} root={props.cwd ?? ''} path="" depth={0} expanded={expanded} showHidden={showHidden} selected={props.selected} selectedPaths={selection.selected} selectedEntries={selectedEntries} statuses={statuses} onToggle={path => { lastUserToggle.current = Date.now(); setExpanded(current => { const next = new Set(current); next.has(path) ? next.delete(path) : next.add(path); return next }) }} onOpenSource={props.onOpenSource} onSelect={selectRow} onContextSelect={contextSelectRow} onCreate={startCreating} onDelete={requestDelete} onRename={renameEntry} onOpen={path => { lastEntry.current = { path, directory: false }; props.onOpen(path) }} onAddToDsh={props.onAddToDsh} onUpload={(directory, files) => void upload(directory, files)} creating={creating} onCreatingChange={value => setCreating(current => current && ({ ...current, value, error: undefined }))} onCreatingCancel={() => setCreating(undefined)} onCreatingSubmit={() => void submitCreating()}/>
    </div>
    {context && <div className="dvw-context-menu" role="menu" style={{ left: Math.min(context.x, window.innerWidth - 160), top: Math.min(context.y, window.innerHeight - 72) }} onPointerDown={event => event.stopPropagation()}>
      <button role="menuitem" onClick={() => startCreating('file', '')}><Icon name="new-file"/>新建文件</button>
      <button role="menuitem" onClick={() => startCreating('directory', '')}><Icon name="new-folder"/>新建文件夹</button>
    </div>}
    {pendingDelete !== undefined && <div className="dvw-confirm-backdrop" role="presentation"><section className="dvw-confirm" role="alertdialog" aria-modal="true" aria-labelledby="dvw-delete-title" aria-describedby="dvw-delete-message"><h2 id="dvw-delete-title">删除{pendingDelete.length > 1 ? ` ${pendingDelete.length} 个项目` : pendingDelete[0]?.kind === 'directory' ? '文件夹' : '文件'}</h2><p id="dvw-delete-message">{pendingDelete.length === 1 ? `是否删除“${pendingDelete[0]?.name}”？` : `是否删除已选择的 ${pendingDelete.length} 个项目？`}</p><p className="dvw-confirm-note">此操作无法撤销。</p><footer><button autoFocus onClick={() => setPendingDelete(undefined)}>取消</button><button className="dvw-danger-button" onClick={() => void remove()}>删除</button></footer></section></div>}
  </>
}

/** Return the workspace-relative directory used by the file picker. */
export function uploadDestination(selectedDirectory?: string): string { return selectedDirectory ?? '' }

/** Join an inline-created entry name to the currently selected Explorer directory. */
export function createdEntryPath(directory: string, name: string): string { return directory ? `${directory}/${name}` : name }

const BINARY_DIFF_FILE = /\.(?:pdf|docx?|odt|xlsx?|ods|pptx?|odp|zip|7z|rar|gz|tgz|bz2|xz|tar|exe|dll|so|dylib|bin|class|jar|war|wasm|o|obj|lib|a|pdb|woff2?|ttf|otf|eot|mp3|m4a|mp4|wav|flac|ogg|mkv|mov|avi|webm|png|jpe?g|gif|bmp|webp|avif|ico|tiff?|pyc|db|sqlite3?|icns)$/i

/** Git prints many PDFs and archives as a text patch, so classify binary diffs by extension instead. */
export function isBinaryDiffPath(path: string): boolean { return BINARY_DIFF_FILE.test(path) }

const IMAGE_PREVIEW_FILE = /\.(?:avif|bmp|gif|ico|jpe?g|png|svg|webp)$/i

/** Files the workbench can show as a document or image preview, which Git changes should open directly. */
export function isPreviewDocumentPath(path: string): boolean { return documentPreviewKind(path) !== undefined || IMAGE_PREVIEW_FILE.test(path) }

/** Replace the final path component while preserving its workspace-relative directory. */
export function renamedPath(path: string, name: string): string { return [...path.split('/').slice(0, -1), name].filter(Boolean).join('/') }

function gitStatusCode(change: GitChange): string {
  if (change.untracked) return 'A'
  const code = change.worktree !== '.' ? change.worktree : change.index
  return code === '?' ? 'A' : code
}

function MarkdownOutline({headings,onClose,onHeading}:{headings:MarkdownHeading[];onClose():void;onHeading(index:number):void}) {
  return <aside className="dvw-outline dvw-editor-outline"><div className="dvw-outline-head"><span><Icon name="list-tree"/> 大纲</span><button className="dvw-icon" title="关闭大纲" onClick={onClose}><Icon name="close"/></button></div><div className="dvw-outline-list">{headings.map(heading=><button className="dvw-outline-item" key={heading.index} style={{paddingLeft:8+(heading.depth-1)*13}} onClick={()=>onHeading(heading.index)}>{heading.text}</button>)}</div></aside>
}

function CodeOutline({symbols,onSelect,depth=0}:{
  symbols:languages.DocumentSymbol[]
  onSelect(symbol:languages.DocumentSymbol):void
  depth?:number
}) {
  if(symbols.length===0&&depth===0)return <span className="dvw-outline-item">当前文件暂无符号</span>
  return <>{symbols.map((symbol,index)=><div key={`${symbol.name}:${symbol.selectionRange.startLineNumber}:${index}`}>
    <button type="button" className="dvw-outline-item" style={{paddingLeft:8+depth*13}} title={symbol.detail||symbol.name} onClick={()=>onSelect(symbol)}>
      <Icon name="code"/> {symbol.name}
    </button>
    {symbol.children!==undefined&&<CodeOutline symbols={symbol.children} onSelect={onSelect} depth={depth+1}/>}
  </div>)}</>
}

// Two lane widths per row let each branch turn meet the next row vertically.
const GRAPH_LANE = 11
const GRAPH_HEIGHT = 2 * GRAPH_LANE
const GRAPH_MID = GRAPH_HEIGHT / 2
const GRAPH_CURVE = 5
const GRAPH_COLORS = ['var(--dvw-graph-ref)','#ffb000','#dc267f','#994f00','#40b0a6','#b66dff']
function graphColor(color:number):string{return GRAPH_COLORS[color]!}
function graphX(lane:number):number{return GRAPH_LANE*(lane+1)}
function graphWidth(row:GraphRow):number{return GRAPH_LANE*(Math.max(row.before.length,row.after.length,row.lane+1)+1)}

export interface GraphTrack { hash: string; color: number }
export interface GraphRow {
  commit: GitCommit
  lane: number
  color: number
  before: GraphTrack[]
  after: GraphTrack[]
  parentLanes: number[]
}

function isGraphHead(commit: GitCommit): boolean {
  return commit.refs.some(ref => ref === 'HEAD' || ref.startsWith('HEAD ->'))
}

export function graphRows(commits: GitCommit[]): GraphRow[] {
  const visible = new Map(commits.map(commit => [commit.hash, commit]))
  let nextColor = 0
  const branchColor = (commit: GitCommit) => isGraphHead(commit) ? 0 : 1 + nextColor++ % (GRAPH_COLORS.length - 1)
  let lanes: GraphTrack[] = []

  return commits.map(commit => {
    const before = lanes
    const incoming = before.findIndex(track => track.hash === commit.hash)
    const lane = incoming < 0 ? before.length : incoming
    const color = before[incoming]?.color ?? branchColor(commit)
    const after: GraphTrack[] = []
    const parentLanes: number[] = []
    const firstParent = commit.parents[0]

    // Each incoming edge keeps its lane until its own target row, even when
    // multiple lanes lead to the same commit. Only the first continues below it.
    for (const track of before) {
      if (track.hash !== commit.hash) after.push(track)
      else if (track === before[lane] && firstParent && visible.has(firstParent)) {
        parentLanes.push(after.length)
        after.push({ hash: firstParent, color })
      }
    }
    commit.parents.forEach((hash, index) => {
      const parent = visible.get(hash)
      if (!parent || (index === 0 && incoming >= 0)) return
      parentLanes.push(after.length)
      after.push({ hash, color: index === 0 ? color : branchColor(parent) })
    })
    lanes = after
    return { commit, lane, color, before, after, parentLanes }
  })
}

/** Move a passing lane with two tangent quarter circles on either side of the midline. */
export function graphTrackPath(from: number, to: number): string {
  if (from === to) return `M ${from} 0 V ${GRAPH_HEIGHT}`
  const direction = Math.sign(to - from)
  const radius = GRAPH_CURVE
  const sweep = direction < 0 ? 1 : 0
  return `M ${from} 0 V ${GRAPH_MID - radius} A ${radius} ${radius} 0 0 ${sweep} ${from + direction * radius} ${GRAPH_MID} H ${to - direction * radius} A ${radius} ${radius} 0 0 ${1 - sweep} ${to} ${GRAPH_MID + radius} V ${GRAPH_HEIGHT}`
}

export function graphParentPath(from: number, to: number): string {
  if (from === to) return `M ${from} ${GRAPH_MID} V ${GRAPH_HEIGHT}`
  const direction = Math.sign(to - from)
  return `M ${from} ${GRAPH_MID} H ${to - direction * GRAPH_LANE} A ${GRAPH_LANE} ${GRAPH_LANE} 0 0 ${direction > 0 ? 1 : 0} ${to} ${GRAPH_HEIGHT}`
}

function graphMergePath(from: number, to: number): string {
  return `M ${from} 0 A ${GRAPH_LANE} ${GRAPH_LANE} 0 0 1 ${from - GRAPH_LANE} ${GRAPH_MID} H ${to}`
}

function GraphNode({row,x,color}:{row:GraphRow;x:number;color:string}) {
  if(isGraphHead(row.commit))return <><circle className="dvw-graph-node" cx={x} cy={GRAPH_MID} r="7" style={{fill:color}}/><circle className="dvw-graph-node" cx={x} cy={GRAPH_MID} r="2" style={{strokeWidth:4}}/></>
  if(row.commit.parents.length>1)return <><circle className="dvw-graph-node" cx={x} cy={GRAPH_MID} r="6" style={{fill:color}}/><circle className="dvw-graph-node" cx={x} cy={GRAPH_MID} r="3" style={{fill:color}}/></>
  return <circle className="dvw-graph-node" cx={x} cy={GRAPH_MID} r="5" style={{fill:color}}/>
}

function GraphTracks({ row }: { row: GraphRow }) {
  const width = graphWidth(row)
  const x = graphX(row.lane)
  return <svg className="dvw-graph-svg" width={width} height={GRAPH_HEIGHT} aria-hidden="true">
    {row.before.map((track, lane) => {
      const from = graphX(lane)
      let path: string
      if (track.hash !== row.commit.hash) {
        // Passing tracks retain object identity, including parallel tracks to the same hash.
        path = graphTrackPath(from, graphX(row.after.indexOf(track)))
      } else {
        path = lane === row.lane ? `M ${x} 0 V ${GRAPH_MID}` : graphMergePath(from, x)
      }
      return <path key={lane} className="dvw-graph-line" d={path} style={{ stroke: graphColor(track.color) }}/>
    })}
    {row.parentLanes.map(lane => <path key={lane} className="dvw-graph-line"
      d={graphParentPath(x, graphX(lane))} style={{ stroke: graphColor(row.after[lane]!.color) }}/>)}
    <GraphNode row={row} x={x} color={graphColor(row.color)}/>
  </svg>
}

function GraphContinuation({row}:{row:GraphRow}) {
  const width=graphWidth(row)
  return <svg className="dvw-graph-continuation" width={width} height="100%" viewBox={`0 0 ${width} 100`} preserveAspectRatio="none" aria-hidden="true">{row.after.map((track,lane)=><line className="dvw-graph-line" key={lane} x1={graphX(lane)} y1="0" x2={graphX(lane)} y2="100" style={{stroke:graphColor(track.color)}}/>)}</svg>
}

export function CommitGraph({ sessionId, repository, commits, expanded, files, onToggle, onOpenFile, hasMore, loading, onLoadMore }: { sessionId?: string; repository?: string; commits: GitCommit[]; expanded?: string; files: Map<string,GitCommitFile[]>; onToggle(commit:GitCommit):void; onOpenFile(commit:GitCommit,file:GitCommitFile):void; hasMore?: boolean; loading?: boolean; onLoadMore?():void }) {
  const [hover, setHover] = useState<{ hash: string; anchor: HTMLElement }>()
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const cancelTimer = () => clearTimeout(timer.current)
  const closeHover = () => { cancelTimer(); setHover(undefined) }
  const leave = () => { cancelTimer(); timer.current = setTimeout(closeHover, 180) }
  const enter = (hash: string, anchor: HTMLElement) => {
    cancelTimer()
    if (hover?.hash !== hash) timer.current = setTimeout(() => setHover({ hash, anchor }), 300)
  }
  useEffect(() => {
    const scroll = (event: Event) => { if (!(event.target instanceof Element && event.target.closest('.dvw-commit-hover'))) closeHover() }
    window.addEventListener('scroll', scroll, true)
    return () => { cancelTimer(); window.removeEventListener('scroll', scroll, true) }
  }, [])
  return <div className="dvw-graph-list" aria-busy={loading || undefined} onScroll={event=>{
    const list = event.currentTarget
    if (hasMore && !loading && list.clientHeight > 0 && list.scrollHeight - list.scrollTop - list.clientHeight <= GRAPH_HEIGHT * 4) onLoadMore?.()
  }}>{graphRows(commits).map(row => {
    const opened=expanded===row.commit.hash
    const changedFiles = opened ? files.get(row.commit.hash) : undefined
    return <div className="dvw-graph-entry" data-expanded={opened} key={row.commit.hash}>
      <button className="dvw-graph-row" style={{height:GRAPH_HEIGHT}} aria-expanded={opened} onMouseEnter={e=>enter(row.commit.hash,e.currentTarget)} onFocus={e=>enter(row.commit.hash,e.currentTarget)} onBlur={leave} onMouseLeave={leave} onKeyDown={e=>{if(e.key==='Escape')closeHover()}} onClick={()=>{closeHover();onToggle(row.commit)}}><GraphTracks row={row}/><span className="dvw-graph-copy"><span className="dvw-graph-subject">{row.commit.subject}</span></span><Icon name={opened?'chevron-down':'chevron-right'}/></button>
      {hover?.hash===row.commit.hash && <CommitHover key={row.commit.hash} sessionId={sessionId} repository={repository} commit={row.commit} anchor={hover.anchor} onEnter={cancelTimer} onLeave={leave} onClose={closeHover} onCopy={()=>void copyText(row.commit.hash)}/>}
      {changedFiles && changedFiles.length > 0 && <div className="dvw-commit-files" style={{paddingLeft:graphWidth(row)+7}}><GraphContinuation row={row}/><div className="dvw-commit-file-list">{changedFiles.map(file=><button className="dvw-commit-file" key={`${file.status}:${file.path}`} onClick={()=>onOpenFile(row.commit,file)}><FileIcon name={file.path.split('/').at(-1) ?? file.path} className="dvw-file-icon"/><span className="dvw-commit-file-name">{file.path.split('/').at(-1)}</span><span className="dvw-commit-file-dir">{file.path.split('/').slice(0,-1).join('/')}</span><span className="dvw-badge">{file.status}</span></button>)}</div></div>}
    </div>
  })}{loading ? <div className="dvw-graph-loading" role="status">正在加载提交…</div> : hasMore && <button className="dvw-graph-more" onClick={onLoadMore}>加载更多提交</button>}</div>
}

function GitGroupHeader({ title, count, expanded, onToggle, children }: { title: string; count?: number; expanded: boolean; onToggle(): void; children?: ReactNode }) {
  return <div className="dvw-group-head"><button className="dvw-group-toggle" aria-expanded={expanded} onClick={onToggle}><Icon name={expanded?'chevron-down':'chevron-right'}/><span>{title}</span></button>{children}{count!==undefined&&<span className="dvw-count">{count}</span>}</div>
}

interface GitPanelProps {
  visible: boolean
  statusSlot: HTMLElement | null
  sessionId: string
  cwd?: string
  preferences: CommitMessagePreferences
  changesView: GitChangesView
  setChangesView(value: GitChangesView): void
  model?: CommitModelSelection
  modelConfigured: boolean
  modelAvailable: boolean
  modelHint: string
  onOpenFile(path: string): void
  onDiff(key: string, diff: GitDiff | undefined, title?: string, sourcePath?: string, preview?: GitCommitPreview, target?: GitDiffTarget): void
}

function Git(props: GitPanelProps & {
  repository?: GitRepository
  multipleRepositories?: boolean
  section?: 'all' | 'changes' | 'graph'
  graphRepositories?: GitRepository[]
  onSelectGraphRepository?(path: string): void
  onGraphExpandedChange?(expanded: boolean): void
  message: string
  updateMessage(update: (previous: string) => string): void
  onDiscover(): Promise<void>
  onClose?(): void
  onCloseOthers?(): void
}) {
  const { sessionId, repository } = props
  const repositoryPath = repository?.path
  const section = props.section ?? 'all'
  const changesVisible = section !== 'graph'
  const graphVisible = section !== 'changes'
  const scope = { sessionId, repository: repositoryPath }
  const { message, updateMessage } = props
  const setMessage = (text: string) => updateMessage(() => text)
  const clearSubmittedMessage = (submitted: string) => updateMessage(current => current.trim() === submitted ? '' : current)
  const [status, setStatus] = useState<GitStatus>()
  const workspacePathFor = (path: string) => {
    if (!repositoryPath || repositoryPath === '.') return path
    if (repositoryPath === '..' || repositoryPath.startsWith('../')) {
      return relativeToWorkspace(props.cwd, `${status?.repository}/${path}`)
    }
    return `${repositoryPath}/${path}`
  }
  const showDiff: GitPanelProps['onDiff'] = (key, diff, title, sourcePath, preview, target) => {
    const scopedKey = repositoryPath && repositoryPath !== '.'
      ? (key.startsWith('commit:') ? 'commit:' : '') + JSON.stringify([repositoryPath, key])
      : key
    props.onDiff(scopedKey, diff && scopeGitDiff(diff, repositoryPath), title, sourcePath && workspacePathFor(sourcePath),
      preview && { ...preview, repository: repositoryPath }, target)
  }
  const [commits,setCommits]=useState<GitCommit[]>([]); const [actionError,setActionError]=useState<GitActionNotice>();const [busy,setBusy]=useState(false); const [expanded,setExpanded]=useState({staged:true,changes:true,graph:section==='graph'||!props.multipleRepositories});const [expandedCommit,setExpandedCommit]=useState<string>();const [commitFileMap,setCommitFileMap]=useState<Map<string,GitCommitFile[]>>(new Map());const [branchMenu,setBranchMenu]=useState(false);const [branches,setBranches]=useState<GitBranch[]>([]);const [newBranch,setNewBranch]=useState('');const [branchError,setBranchError]=useState<string>();const [generating,setGenerating]=useState(false);const [commitMenu,setCommitMenu]=useState(false)
  useEffect(()=>{if(section==='graph')props.onGraphExpandedChange?.(expanded.graph)},[expanded.graph,props.onGraphExpandedChange,section])
  const [branchMenuLocation, setBranchMenuLocation] = useState<'panel' | 'status'>('panel')
  const generation = useRef<AbortController>(undefined)
  useEffect(() => () => generation.current?.abort(), [])
  const [repositoryExpanded, setRepositoryExpanded] = useState(true)
  const tree = props.changesView === 'tree'
  const [sort, setSort] = useState<'path'|'name'|'status'>(() => {
    const saved = localStorage.getItem('dvw:git-sort')
    return saved === 'status' || saved === 'name' ? saved : 'path'
  })
  const [gitOutput, setGitOutput] = useState<string>()
  const [cloneOpen,setCloneOpen] = useState(false)
  const [creatingTag,setCreatingTag] = useState(false)
  const [editingMessage, setEditingMessage] = useState(false)
  const messageInput = useRef<HTMLTextAreaElement>(null)
  const [toolsSelection, setToolsSelection] = useState<GitToolsSelection>()
  const [toolsOpen, setToolsOpen] = useState(false)
  const openTools = (selection?: GitToolsSelection) => {
    if (selection !== undefined || toolsSelection === undefined) setToolsSelection(selection ?? {})
    setToolsOpen(true)
  }
  const refreshVersion = useRef(0)
  const commitPaging = useRef({ skip: 0, hasMore: false, loading: false })
  const [hasMoreCommits, setHasMoreCommits] = useState(false)
  const [loadingCommits, setLoadingCommits] = useState(false)
  const refresh = useCallback(async () => {
    const version = ++refreshVersion.current
    // Refresh owns the next first page; any older append must now be ignored.
    commitPaging.current = { skip: 0, hasMore: false, loading: true }
    setHasMoreCommits(false)
    setLoadingCommits(props.visible)
    try {
      const [nextStatus, nextCommits] = await Promise.all([
        api<GitStatus>('git.status',{sessionId, repository:repositoryPath}),
        props.visible && graphVisible ? api<GitCommit[]>('git.action',{sessionId, repository:repositoryPath,action:'log',skip:0}) : Promise.resolve([]),
      ])
      if (version === refreshVersion.current) {
        setStatus(nextStatus)
        setCommits(nextCommits)
        commitPaging.current = { skip: nextCommits.length, hasMore: nextCommits.length === GIT_LOG_PAGE_SIZE, loading: false }
        setHasMoreCommits(commitPaging.current.hasMore)
      }
    } catch (error) {
      if (version !== refreshVersion.current) return
      if (error instanceof ApiError && error.code === 'not-repository') {
        setStatus(undefined)
        setCommits([])
      } else {
        setActionError(gitActionErrorNotice('refresh', error))
      }
    } finally {
      if (version === refreshVersion.current) {
        commitPaging.current.loading = false
        setLoadingCommits(false)
      }
    }
  }, [sessionId, repositoryPath, props.visible, graphVisible])
  const loadMoreCommits = async () => {
    const page = commitPaging.current
    if (!props.visible || !graphVisible || page.loading || !page.hasMore) return
    const version = refreshVersion.current
    page.loading = true
    setLoadingCommits(true)
    try {
      const rows = await api<GitCommit[]>('git.action', { sessionId, repository: repositoryPath, action: 'log', skip: page.skip })
      if (version !== refreshVersion.current) return
      setCommits(current => {
        if (version !== refreshVersion.current) return current
        const seen = new Set(current.map(commit => commit.hash))
        return [...current, ...rows.filter(commit => {
          if (seen.has(commit.hash)) return false
          seen.add(commit.hash)
          return true
        })]
      })
      page.skip += rows.length
      page.hasMore = rows.length === GIT_LOG_PAGE_SIZE
      setHasMoreCommits(page.hasMore)
    } catch (error) {
      if (version === refreshVersion.current) setActionError(gitActionErrorNotice('refresh', error))
    } finally {
      if (version === refreshVersion.current) {
        page.loading = false
        setLoadingCommits(false)
      }
    }
  }
  useEffect(() => {
    const indexChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ sessionId: string; repository?: string }>).detail
      if (detail.sessionId === sessionId && detail.repository === repositoryPath) void refresh()
    }
    window.addEventListener('dvw-git-index-changed', indexChanged)
    return () => window.removeEventListener('dvw-git-index-changed', indexChanged)
  }, [sessionId, repositoryPath, refresh])
  const refreshDebounced = useDebouncedCallback(refresh, 500)
  useEffect(()=>{void refresh();return()=>{refreshVersion.current++}},[refresh])
  useEffect(()=>{const fn=()=>refreshDebounced();window.addEventListener('dvw-files-changed',fn);return()=>window.removeEventListener('dvw-files-changed',fn)},[refreshDebounced])
  const action = async (name: string, path?: string, value?: string) => {
    setBusy(true)
    setActionError(undefined)
    try {
      const result = await api<GitStatus | GitDiff>('git.action', { ...scope, action: name, path, value })
      if (name === 'diff' && 'diff' in result && path !== undefined) {
        const mode = value === 'staged' || value === 'untracked' ? value : 'worktree'
        showDiff(mode === 'staged' ? `staged:${path}` : path, result, path.split('/').at(-1), path,
          undefined, { path, mode, repository: repositoryPath })
      } else {
        setStatus(result as GitStatus)
        await refresh()
        if (name === 'clone') await props.onDiscover()
        window.dispatchEvent(new Event('dvw-files-changed'))
      }
      return true
    } catch (error) {
      setActionError(gitActionErrorNotice(name, error, changed.length > 0))
      return false
    } finally { setBusy(false) }
  }
  useEffect(()=>{if(!branchMenu)return;const close=()=>setBranchMenu(false);const escape=(event:KeyboardEvent)=>{if(event.key==='Escape')close()};window.addEventListener('pointerdown',close);window.addEventListener('keydown',escape);return()=>{window.removeEventListener('pointerdown',close);window.removeEventListener('keydown',escape)}},[branchMenu])
  useEffect(()=>{if(!commitMenu)return;const close=()=>setCommitMenu(false);const escape=(event:KeyboardEvent)=>{if(event.key==='Escape')close()};window.addEventListener('pointerdown',close);window.addEventListener('keydown',escape);return()=>{window.removeEventListener('pointerdown',close);window.removeEventListener('keydown',escape)}},[commitMenu])
  useEffect(()=>{if(actionError===undefined)return;const escape=(event:KeyboardEvent)=>{if(event.key==='Escape')setActionError(undefined)};window.addEventListener('keydown',escape);return()=>window.removeEventListener('keydown',escape)},[actionError])
  const openBranchMenu=async(location:'panel'|'status'='panel')=>{if(branchMenu&&branchMenuLocation===location){setBranchMenu(false);return}setBranchMenuLocation(location);setBusy(true);setActionError(undefined);try{setBranches(await api<GitBranch[]>('git.action',{...scope,action:'branch.list'}));setBranchMenu(true)}catch(error){setActionError(gitActionErrorNotice('branch.list',error))}finally{setBusy(false)}}
  const switchBranch=async(name:string)=>{if(name===status?.branch){setBranchMenu(false);return}setBusy(true);try{setStatus(await api<GitStatus>('git.action',{...scope,action:'branch.switch',value:name}));setBranchMenu(false);refresh()}catch(error){setBranchError(branchErrorMessage(error))}finally{setBusy(false)}}
  const createBranch=async()=>{const name=newBranch.trim();if(name==='')return;setBusy(true);try{setStatus(await api<GitStatus>('git.action',{...scope,action:'branch.create',value:name}));setNewBranch('');setBranchMenu(false);refresh()}catch(error){setBranchError(branchErrorMessage(error))}finally{setBusy(false)}}
  const toggleCommit=async(commit:GitCommit)=>{if(expandedCommit===commit.hash){setExpandedCommit(undefined);return}setExpandedCommit(commit.hash);if(commitFileMap.has(commit.hash))return;setBusy(true);setActionError(undefined);try{const files=await api<GitCommitFile[]>('git.action',{...scope,action:'commit.files',value:commit.hash});setCommitFileMap(current=>new Map(current).set(commit.hash,files))}catch(error){setActionError(gitActionErrorNotice('commit.files',error))}finally{setBusy(false)}}
  const openCommitFile=async(commit:GitCommit,file:GitCommitFile)=>{const title=file.path.split('/').at(-1)??file.path;if(isPreviewDocumentPath(file.path)){showDiff(`commit:${commit.hash}:${file.path}`,undefined,title,file.path,{commit:commit.hash,path:file.path});return}setBusy(true);setActionError(undefined);try{const result=await api<GitDiff>('git.action',{...scope,action:'commit.file.diff',path:file.path,value:commit.hash});showDiff(`commit:${commit.hash}:${file.path}`,result,title,file.path)}catch(error){setActionError(gitActionErrorNotice('commit.file.diff',error))}finally{setBusy(false)}}
  const generateMessage = async () => {
    if (generation.current) {
      generation.current.abort()
      generation.current = undefined
      setGenerating(false)
      return
    }
    if (!props.model || !props.modelAvailable) return
    const controller = new AbortController()
    generation.current = controller
    setGenerating(true)
    setActionError(undefined)
    try {
      const selection = props.modelConfigured ? {provider:props.model.provider, model:props.model.model} : {}
      const result = await api<{message:string}>('git.commitMessage', {...scope, ...selection, ...props.preferences}, controller.signal)
      if (!controller.signal.aborted) setMessage(result.message)
    } catch (error) {
      if (!controller.signal.aborted) setActionError(gitActionErrorNotice('commitMessage', error))
    } finally {
      if (generation.current === controller) { generation.current = undefined; setGenerating(false) }
    }
  }
  const staged=status?.changes.filter(change=>!change.conflicted&&change.index!=='.'&&change.index!=='?')??[]
  const changed=status?.changes.filter(change=>!change.conflicted&&(change.worktree!=='.'||change.untracked))??[]
  const commitChanges=async(name:'commit'|'commit.amend'='commit')=>{
    const value=message.trim()
    if(value==='')return false
    if(name==='commit'&&staged.length===0){setActionError(noStagedCommitNotice(changed.length>0));return false}
    const complete=await action(name,undefined,value)
    if(complete)clearSubmittedMessage(value)
    return complete
  }
  const commitThen=async(next:'push'|'sync')=>{setCommitMenu(false);if(await commitChanges())await action(next)}
  const stageAllAndCommit=async()=>{
    const value=message.trim()
    if(value==='')return
    setActionError(undefined)
    if(!await action('stage.all'))return
    if(await action('commit',undefined,value))clearSubmittedMessage(value)
  }
  const renderChange=(change:GitStatus['changes'][number],group:'staged'|'worktree')=><div className="dvw-change" key={`${group}:${change.path}`} onClick={()=>void action('diff',change.path,change.untracked?'untracked':group)}><FileIcon name={change.path.split('/').at(-1) ?? change.path}/><span className="dvw-change-path" title={change.path}>{change.path.split('/').at(-1)}{!tree&&<small>{change.path.split('/').slice(0,-1).join('/')}</small>}</span><button className="dvw-icon" title="文件历史与逐行归属" onClick={event=>{event.stopPropagation();openTools({path:change.path})}}><Icon name="history"/></button><button className="dvw-icon" title={group==='staged'?'取消暂存':'暂存更改'} onClick={event=>{event.stopPropagation();void action(group==='staged'?'unstage':'stage',change.path)}}><Icon name={group==='staged'?'remove':'add'}/></button>{group==='worktree'&&<button className="dvw-icon" title="放弃更改" onClick={event=>{event.stopPropagation();if(confirm(`放弃 ${change.path} 的更改？此操作无法撤销。`))void action('discard',change.path,change.untracked?'untracked':undefined)}}><Icon name="discard"/></button>}<span className="dvw-badge">{change.untracked?'U':group==='staged'?change.index:change.worktree}</span></div>
  const branchPicker = status && branchMenu && <div className="dvw-branch-menu" role="menu" onPointerDown={event=>event.stopPropagation()}><div className="dvw-branch-current">当前分支：{status.branch}</div><div className="dvw-branch-list">{branches.map(branch=><button key={branch.name} role="menuitem" data-active={branch.name===status.branch} disabled={busy||branch.worktree!==undefined} title={branch.worktree!==undefined?`已在工作树 ${branch.worktree} 中检出`:undefined} onClick={()=>void switchBranch(branch.name)}><Icon name={branch.name===status.branch?'check':'git-branch'}/><span>{branch.name}</span>{branch.worktree!==undefined&&<span className="dvw-branch-worktree">工作树</span>}</button>)}</div><div className="dvw-branch-create"><input className="dvw-input" value={newBranch} placeholder="新分支名称" onChange={event=>setNewBranch(event.target.value)} onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();void createBranch()}}}/><button className="dvw-icon dvw-branch-create-button" title="创建并切换分支" disabled={busy||!newBranch.trim()} onClick={()=>void createBranch()}><Icon name="add"/></button></div></div>
  const remote = () => openTools({view:'remote'})
  const discardAll = () => { if (confirm('放弃所有已跟踪和未跟踪的更改？此操作无法撤销。')) void action('discard.all') }
  const commands: ScmCommand[] = [
    { label: tree ? '以列表形式查看' : '以树形式查看', run: () => props.setChangesView(tree ? 'list' : 'tree') },
    { label: '查看和排序', children: ([['path','路径'],['name','名称'],['status','状态']] as const).map(([key,label]) => ({label:(sort===key?'✓ ':'')+label, run:()=>{setSort(key);localStorage.setItem('dvw:git-sort',key)}})) },
    { label:'拉取', divider:true, run:()=>void action('pull') }, { label:'推送', run:()=>void action('push') },
    { label:'克隆…', run:()=>setCloneOpen(true) },
    { label:'签出到…', run:()=>void openBranchMenu() }, { label:'抓取', run:()=>void action('fetch') },
    { label:'提交', divider:true, children:[{label:'提交暂存的更改',disabled:!message.trim(),run:()=>void commitChanges()},{label:'修改上次提交',disabled:!message.trim(),run:()=>void commitChanges('commit.amend')},{label:'提交历史',run:()=>openTools({view:'history'})}] },
    { label:'更改', children:[{label:'暂存所有更改',disabled:!changed.length,run:()=>void action('stage.all')},{label:'取消暂存所有更改',disabled:!staged.length,run:()=>void action('unstage.all')},{label:'放弃所有更改',disabled:!changed.length,run:discardAll}] },
    { label:'拉取，推送', children:[{label:'拉取',run:()=>void action('pull')},{label:'推送',run:()=>void action('push')},{label:'同步更改',run:()=>void action('sync')}] },
    { label:'分支', children:[{label:'切换或创建分支…',run:()=>void openBranchMenu()},{label:'管理分支…',run:remote}] },
    { label:'远程', children:[{label:'抓取所有远端',run:()=>void action('fetch')},{label:'同步与分支…',run:remote}] },
    { label:'存储', run:()=>openTools({view:'stash'}) }, { label:'标记', children:[
      {label:'创建标记…',run:()=>setCreatingTag(true)},
      {label:'列出标记',run:()=>{void api<string[]>('git.action',{...scope,action:'refs'}).then(refs=>setGitOutput(refs.filter(ref=>ref.startsWith('refs/tags/')).map(ref=>ref.slice(10)).join('\n')||'没有标记')).catch(error=>setActionError(gitActionErrorNotice('refs',error))) }}
    ] },
    { label:'显示 Git 输出', divider:true, run:()=>{void api<string>('git.action',{...scope,action:'output'}).then(setGitOutput).catch(error=>setActionError(gitActionErrorNotice('output',error)))} },
    { label:'打开提交消息编辑器',run:()=>setEditingMessage(true) },
    { label:'Git 工具',run:()=>openTools() },
    ...(props.onClose ? [{ label: '关闭仓库', divider: true, disabled: busy, run: props.onClose }] : []),
    ...(props.onCloseOthers ? [{ label: '关闭其他仓库', disabled: busy, run: props.onCloseOthers }] : []),
  ]
  const changesPane = !changesVisible || status === undefined ? null : <section className="dvw-scm-changes" data-expanded={repositoryExpanded}>
    <div className="dvw-scm-controls">
      <div className="dvw-scm-head">
        <button className="dvw-group-toggle" aria-expanded={repositoryExpanded} title={props.multipleRepositories?`${repository?.name} (${repositoryPath})`:repository?.name} onClick={()=>setRepositoryExpanded(!repositoryExpanded)}><Icon name={repositoryExpanded?'chevron-down':'chevron-right'}/>{props.multipleRepositories&&<Icon name="repo"/>}<span className="dvw-scm-repository-name">{props.multipleRepositories?repository?.name:'提交'}</span></button>
        {props.multipleRepositories&&<button className="dvw-icon" title={`切换分支（${status?.branch}）`} aria-label={`${repository?.name}：切换分支，当前 ${status?.branch}`} aria-haspopup="menu" aria-expanded={branchMenu&&branchMenuLocation==='panel'} disabled={busy} onClick={()=>void openBranchMenu()}><Icon name="git-branch"/></button>}
        <button className="dvw-icon" title="提交" disabled={busy||!message.trim()} onClick={()=>void commitChanges()}><Icon name="check"/></button>
        <button className="dvw-icon" title="刷新" disabled={busy} onClick={refresh}><Icon name="refresh"/></button>
        <button className="dvw-icon" title="Git 工具" onClick={()=>openTools()}><Icon name="tools"/></button>
        <button className="dvw-icon" title="提交历史" onClick={()=>openTools({view:'history'})}><Icon name="history"/></button>
        <button className="dvw-icon" title="编辑提交消息" onClick={()=>setEditingMessage(true)}><Icon name="edit"/></button>
        <ScmMenu commands={commands}/>
        {branchMenu&&branchMenuLocation==='panel'&&branchPicker}
      </div>
      {repositoryExpanded&&<div className="dvw-commit"><div className="dvw-commit-box"><textarea ref={messageInput} className="dvw-textarea dvw-commit-input" rows={1} value={message} onChange={event=>setMessage(event.target.value)} onKeyDown={event=>{if((event.ctrlKey||event.metaKey)&&event.key==='Enter'&&message.trim()){event.preventDefault();void commitChanges()}}} placeholder={`消息 (${isMacPlatform()?'⌘':'Ctrl+'}Enter 提交)`}/><button className="dvw-commit-ai" disabled={!generating&&(busy||!props.modelAvailable||(status?.changes.length??0)===0)} aria-busy={generating} title={generating?'停止生成提交信息':props.modelAvailable?'根据当前更改生成提交信息':props.modelHint} aria-label={generating?'停止生成提交信息':'生成提交信息'} onClick={()=>void generateMessage()}>{generating?<span className="dvw-scm-stop" aria-hidden="true"/>:<Icon name="sparkle"/>}</button></div><div className="dvw-commit-actions"><button className="dvw-commit-button" disabled={busy||!message.trim()||(status?.changes.length??0)===0} title={staged.length===0?'没有已暂存的更改':'提交暂存的更改'} onClick={()=>void commitChanges()}><Icon name="check"/> 提交</button><button className="dvw-commit-more" disabled={busy||!message.trim()||(status?.changes.length??0)===0} aria-haspopup="menu" aria-expanded={commitMenu} title="更多提交操作" aria-label="更多提交操作" onClick={()=>setCommitMenu(value=>!value)}><Icon name="chevron-down"/></button>{commitMenu&&<div className="dvw-commit-menu" role="menu" onPointerDown={event=>event.stopPropagation()}><button role="menuitem" onClick={()=>{setCommitMenu(false);void commitChanges()}}>提交</button><button role="menuitem" onClick={()=>{setCommitMenu(false);void commitChanges('commit.amend')}}>提交（修改）</button><div className="dvw-commit-menu-sep" role="separator"/><button role="menuitem" onClick={()=>void commitThen('push')}>提交和推送</button><button role="menuitem" onClick={()=>void commitThen('sync')}>提交和同步</button></div>}</div></div>}
    </div>
    {repositoryExpanded&&<div className="dvw-git">{(status?.operation||status?.changes.some(change=>change.conflicted))&&<button className="dvw-commit-file" onClick={()=>openTools({ view: 'conflicts' })}><Icon name="warning"/> 处理 Git 操作与冲突</button>}{staged.length>0&&<section><GitGroupHeader title="暂存的更改" count={staged.length} expanded={expanded.staged} onToggle={()=>setExpanded(value=>({...value,staged:!value.staged}))}><button className="dvw-icon" title="取消暂存所有更改" onClick={()=>void action('unstage.all')}><Icon name="remove"/></button></GitGroupHeader>{expanded.staged&&<ChangeList files={staged} tree={tree} sort={sort} renderFile={change=>renderChange(change,'staged')}/>}</section>}<section><GitGroupHeader title="更改" count={changed.length} expanded={expanded.changes} onToggle={()=>setExpanded(value=>({...value,changes:!value.changes}))}><button className="dvw-icon" title="放弃所有更改" onClick={discardAll}><Icon name="discard"/></button><button className="dvw-icon" title="暂存所有更改" onClick={()=>void action('stage.all')}><Icon name="add"/></button></GitGroupHeader>{expanded.changes&&<ChangeList files={changed} tree={tree} sort={sort} renderFile={change=>renderChange(change,'worktree')}/>}</section></div>}
  </section>
  const graphPane = <section className="dvw-graph" hidden={section==='all'&&props.multipleRepositories&&!repositoryExpanded} data-expanded={expanded.graph}>
    <GitGroupHeader title="图表" expanded={expanded.graph} onToggle={()=>setExpanded(value=>({...value,graph:!value.graph}))}>
      {section==='graph'&&props.graphRepositories!==undefined&&<span className="dvw-graph-repository-picker"><span className="dvw-graph-repository-picker-label" aria-hidden="true">{repository?.name??''}</span><select className="dvw-graph-repository-select" aria-label="选择图表仓库" value={repositoryPath??''} onChange={event=>props.onSelectGraphRepository?.(event.target.value)}>{props.graphRepositories.map(row=><option key={row.path} value={row.path}>{row.name}</option>)}</select></span>}
      <button className="dvw-icon" title="刷新提交图表" onClick={refresh}><Icon name="refresh"/></button>
    </GitGroupHeader>
    {expanded.graph&&<CommitGraph sessionId={sessionId} repository={repositoryPath} commits={commits} expanded={expandedCommit} files={commitFileMap} onToggle={commit=>void toggleCommit(commit)} onOpenFile={(commit,file)=>void openCommitFile(commit,file)} hasMore={hasMoreCommits} loading={loadingCommits} onLoadMore={()=>void loadMoreCommits()}/>}
  </section>
  return <>
    {status && props.statusSlot && createPortal(<div className="dvw-scm-status">
      <button className="dvw-branch" title="切换分支" aria-haspopup="menu" aria-expanded={branchMenu&&branchMenuLocation==='status'} onClick={()=>void openBranchMenu('status')}><Icon name="git-branch"/> <span className="dvw-status-branch-name">{status.branch}</span></button>
      <button className="dvw-branch" title="同步更改（先拉取再推送）" disabled={busy} onClick={()=>void action('sync')}><Icon name="refresh"/> ↓{status.behind} ↑{status.ahead}</button>
      {branchMenu&&branchMenuLocation==='status'&&branchPicker}
    </div>,props.statusSlot)}
    {props.visible&&status&&(section==='graph'
      ? graphPane
      : <ScmPanes split={section==='all'&&!props.multipleRepositories&&repositoryExpanded&&expanded.graph} stacked={props.multipleRepositories}>
        {changesVisible?changesPane:<></>}
        {graphVisible?graphPane:<></>}
      </ScmPanes>)}
    {(cloneOpen||creatingTag)&&<dialog className="dvw-scm-dialog" ref={node=>{if(node&&!node.open)node.showModal()}} onCancel={()=>{setCloneOpen(false);setCreatingTag(false)}}>
      <form onSubmit={event=>{
        event.preventDefault()
        const data=new FormData(event.currentTarget)
        if (creatingTag) void action('tag.create',undefined,String(data.get('tag')).trim())
        else void action('clone',String(data.get('folder')).trim(),String(data.get('url')).trim())
        setCloneOpen(false);setCreatingTag(false)
      }}>
        <h3>{creatingTag?'创建标记':'克隆仓库'}</h3>
        {creatingTag?<label>标记名称<input className="dvw-input" name="tag" required autoFocus/></label>:<>
          <label>HTTPS 仓库地址<input className="dvw-input" type="url" name="url" required autoFocus/></label>
          <label>工作区内的新文件夹<input className="dvw-input" name="folder" required/></label>
        </>}
        <button type="button" onClick={()=>{setCloneOpen(false);setCreatingTag(false)}}>取消</button>
        <button>{creatingTag?'创建':'克隆'}</button>
      </form>
    </dialog>}
    {(editingMessage || gitOutput!==undefined)&&<dialog className="dvw-scm-dialog" ref={node=>{if(node&&!node.open)node.showModal()}} onCancel={()=>{setEditingMessage(false);setGitOutput(undefined)}}>
      <h3>{editingMessage?'提交消息':'Git 输出'}</h3>
      {editingMessage?<textarea autoFocus className="dvw-textarea" value={message} onChange={event=>setMessage(event.target.value)}/>:<pre>{gitOutput}</pre>}
      <button onClick={()=>{setEditingMessage(false);setGitOutput(undefined);messageInput.current?.focus()}}>关闭</button>
    </dialog>}
    {status&&toolsSelection&&<GitTools key={JSON.stringify(toolsSelection)} open={toolsOpen} sessionId={sessionId} repository={repositoryPath} status={status} selection={toolsSelection} onClose={()=>setToolsOpen(false)} onRefresh={refresh} onOpenFile={path=>props.onOpenFile(workspacePathFor(path))} onDiff={showDiff}/>}
    {actionError!==undefined&&createPortal(<div className="dvw-confirm-backdrop dvw-git-dialog-layer" role="presentation" onMouseDown={()=>setActionError(undefined)}><section className="dvw-confirm dvw-git-error-dialog" role="alertdialog" aria-modal="true" aria-labelledby="dvw-git-error-title" aria-describedby="dvw-git-error-message" onMouseDown={event=>event.stopPropagation()}><header className="dvw-git-error-head"><span className="dvw-git-error-mark" aria-hidden="true"><Icon name="git-commit"/></span><div><h2 id="dvw-git-error-title">{actionError.title}</h2><p id="dvw-git-error-message">{actionError.message}</p></div></header>{actionError.detail!==undefined&&<details className="dvw-git-error-detail"><summary>技术详情</summary><pre>{actionError.detail}</pre></details>}<footer><button autoFocus onClick={()=>setActionError(undefined)}>{actionError.canStageAll?'取消':'知道了'}</button>{actionError.canStageAll&&<button className="dvw-git-error-primary" onClick={()=>void stageAllAndCommit()}>暂存全部并提交</button>}</footer></section></div>,document.body)}
    {branchError!==undefined&&<div className="dvw-confirm-backdrop" role="presentation" onMouseDown={()=>setBranchError(undefined)}><section className="dvw-confirm" role="alertdialog" aria-modal="true" aria-labelledby="dvw-branch-error-title" onMouseDown={event=>event.stopPropagation()}><h2 id="dvw-branch-error-title">无法切换分支</h2><p className="dvw-branch-error-message">{branchError}</p><footer><button autoFocus onClick={()=>setBranchError(undefined)}>确定</button></footer></section></div>}
  </>
}

const ExplorerView = memo(Explorer)
const GitView = memo(function GitView(props: GitPanelProps) {
  const [discoveredRepositories, setRepositories] = useState<GitRepository[]>()
  const closedKey = `dvw:git-closed-repositories:${props.cwd ?? props.sessionId}`
  const [closedRepositories, setClosedRepositories] = useState<Set<string>>(() => {
    const saved = readActivityJSON(closedKey)
    return new Set(Array.isArray(saved) ? saved.filter((path): path is string => typeof path === 'string') : [])
  })
  useEffect(() => {
    try { localStorage.setItem(closedKey, JSON.stringify([...closedRepositories])) } catch { /* Storage may be unavailable; closing still works for this view. */ }
  }, [closedKey, closedRepositories])
  const repositories = discoveredRepositories?.filter(row => !closedRepositories.has(row.path))
  const closed = discoveredRepositories?.filter(row => closedRepositories.has(row.path)) ?? []
  const [selected, setSelected] = useState<string>()
  const [sharedGraphExpanded, setSharedGraphExpanded] = useState(true)
  const [discoveryError, setDiscoveryError] = useState<string>()
  const discovery = useRef<AbortController>(undefined)
  const [drafts, setDrafts] = useState(() => new Map<string, string>())
  const { sessionId } = props
  const discover = useCallback(async () => {
    discovery.current?.abort()
    const controller = new AbortController()
    discovery.current = controller
    setDiscoveryError(undefined)
    try {
      const rows = await api<GitRepository[]>('git.repositories', { sessionId }, controller.signal)
      if (controller.signal.aborted) return
      if (!Array.isArray(rows)) throw new Error('宿主未返回 Git 仓库列表。')
      setRepositories(rows)
    } catch (error) {
      if (!controller.signal.aborted) setDiscoveryError(error instanceof Error ? error.message : String(error))
    }
  }, [sessionId])
  useEffect(() => {
    if (!props.visible) return
    void discover()
    return () => discovery.current?.abort()
  }, [discover, props.visible])

  const repository = repositories?.find(row => row.path === selected) ?? repositories?.[0]
  const closeRepositories = (paths: string[]) => {
    setClosedRepositories(current => new Set([...current, ...paths]))
    setSelected(current => paths.includes(current ?? '') ? repositories?.find(row => !paths.includes(row.path))?.path : current)
  }
  const reopenRepositories = (paths: string[]) => {
    setClosedRepositories(current => new Set([...current].filter(path => !paths.includes(path))))
    setSelected(paths[0])
  }
  const repositoryActions = (path: string) => ({
    onClose: () => closeRepositories([path]),
    onCloseOthers: repositories !== undefined && repositories.length > 1
      ? () => closeRepositories(repositories.filter(row => row.path !== path).map(row => row.path)) : undefined,
  })
  const draftKey = repository?.path ?? '.'
  const updateMessage = (path: string, update: (previous: string) => string) => setDrafts(current => {
    const previous = current.get(path) ?? ''
    const message = update(previous)
    if (message === previous) return current
    const next = new Map(current)
    if (message === '') next.delete(path)
    else next.set(path, message)
    return next
  })
  return <>
    {props.visible && <>
      <div className="dvw-side-head dvw-scm-title"><strong>源代码管理</strong>
        <div className="dvw-toolbar">
          <button type="button" className="dvw-icon" title="刷新 Git 仓库" aria-label="刷新 Git 仓库" onClick={() => void discover()}><Icon name="refresh"/></button>
          {closed.length > 0 && <ScmMenu label="仓库操作" commands={[{
            label: '重新打开已关闭的仓库', children: [
              { label: '全部仓库', run: () => reopenRepositories(closed.map(row => row.path)) },
              ...closed.map((row, index) => ({ label: `${row.name}（${row.path}）`, divider: index === 0, run: () => reopenRepositories([row.path]) })),
            ],
          }]}/>}
        </div>
      </div>
      {repositories === undefined && discoveryError === undefined && <div className="dvw-message" role="status">正在查找 Git 仓库…</div>}
      {discoveryError && <div className="dvw-error" role="alert">{discoveryError}</div>}
      {repositories?.length === 0 && <div className="dvw-message" role="status">{closed.length > 0 ? '所有 Git 仓库均已关闭，可从“仓库操作”重新打开。' : '当前工作区没有 Git 仓库。'}</div>}
    </>}
    {repositories !== undefined && repositories.length > 0 && (discoveredRepositories?.length ?? 0) > 1 ? (
      <ScmPanes split={sharedGraphExpanded} hidden={!props.visible}>
        <div className="dvw-scm-repository-panels">
          {repositories.map(row => <section className="dvw-scm-repository" key={row.path} data-repository={row.path}
            data-active={row.path === repository?.path} aria-label={`Git 仓库：${row.name}（${row.path}）`}
            onPointerDownCapture={()=>setSelected(row.path)} onFocusCapture={()=>setSelected(row.path)}>
            <Git {...props} {...repositoryActions(row.path)} repository={row} multipleRepositories section="changes"
              statusSlot={row.path===repository?.path?props.statusSlot:null}
              message={drafts.get(row.path)??''} updateMessage={update=>updateMessage(row.path,update)} onDiscover={discover}/>
          </section>)}
        </div>
        <div className="dvw-scm-shared-graph-host">
          <Git {...props} key={`graph:${repository?.path}`} repository={repository} multipleRepositories section="graph"
            visible={props.visible} statusSlot={null} graphRepositories={repositories}
            onSelectGraphRepository={setSelected} onGraphExpandedChange={setSharedGraphExpanded}
            message="" updateMessage={()=>{}} onDiscover={discover}/>
        </div>
      </ScmPanes>
    ) : repositories?.length !== 0 && <Git {...props} key={draftKey} section="all"
      {...(repository ? repositoryActions(repository.path) : {})}
      visible={props.visible && (repositories !== undefined || discoveryError !== undefined)}
      repository={repository} message={drafts.get(draftKey) ?? ''} updateMessage={update=>updateMessage(draftKey,update)} onDiscover={discover}/>}
  </>
})

export function Workbench({ service, browser, rightSidebar, nativeConversation, nativeConversationInput, conversationMenus, sessionId, cwd, navigation, archivedCurrent, onArchivedCurrent, dshPanelId: hostDshPanelId, onOpenDshPanel, onRestoreConversation, onCloseDshPanel, openSettings }: { service: VscodeWorkbench; browser?: NativeBrowser; rightSidebar?: ISidebarRight; nativeConversation?: NativeConversation; nativeConversationInput?: ConversationReferenceInput; conversationMenus?: DshConversationMenus; sessionId?: string; cwd?: string; navigation?: DshNavigation; archivedCurrent?: string; onArchivedCurrent?(id?: string): void; dshPanelId?: string; onOpenDshPanel?(panelId: string): void; onRestoreConversation?(): void; onCloseDshPanel?(): void; openSettings?(): void }) {
  const [snapshot, setSnapshot] = useState(() => service.getSnapshot()); const [panels, setPanels] = useState(() => service.getPanels())
  // Paths the host declined to watch; shown so a missing notification is never a mystery.
  const [watchSkipped, setWatchSkipped] = useState<Array<{ path: string; reason: string }>>([])
  // Bumped when the files socket drops, so the effect reconnects and resends the manifest.
  const [watchRetry, setWatchRetry] = useState(0)
  useEffect(() => service.subscribe(() => { setSnapshot(service.getSnapshot()); setPanels(service.getPanels()) }), [service])
  const [workspace,setWorkspace]=useState<{cwd:string;name:string}>()
  const [groups,setGroups]=useState<EditorGroup[]>(()=>[{id:'pane-1',tabs:[]}])
  const previewViews = useRef(new Map<string, PreviewView>())
  const previewView = (groupId: string, path: string): PreviewView => {
    const key = JSON.stringify([sessionId, groupId, path])
    let view = previewViews.current.get(key)
    if (view === undefined) { view = {}; previewViews.current.set(key, view) }
    return view
  }
  useEffect(() => {
    const open = new Set(groups.flatMap(group => group.tabs.map(tab => JSON.stringify([sessionId, group.id, tab.path]))))
    for (const key of previewViews.current.keys()) if (!open.has(key)) previewViews.current.delete(key)
  }, [groups, sessionId])
  const [conversationTab, setConversationTab] = useState<{ sessionId: string; group: string; index: number; active: boolean }>()
  const dockedConversation = conversationTab?.sessionId === sessionId && groups.some(group => group.id === conversationTab?.group)
    ? conversationTab : undefined
  const [focusedId,setFocusedId]=useState('pane-1')
  const [layout,setLayout]=useState<PaneNode>(()=>createLeaf('pane-1'))
  // Reads and writes of the focused group go through this ref, so a handler that focuses a pane
  // and then mutates tabs in the same tick still targets the pane it just focused.
  const focusedRef=useRef('pane-1')
  const focusedGroup=groups.find(group=>group.id===focusedId)??groups[0]!
  const tabs=focusedGroup.tabs
  const active=dockedConversation?.active && dockedConversation.group === focusedId ? undefined : focusedGroup.active
  const debugState = useSyncExternalStore(debugController.subscribe, debugController.getSnapshot)
  // F5 must work even when the debug panel is closed, so the session is registered here.
  const debugWorkspace = workspace?.cwd ?? cwd
  useEffect(() => { if (sessionId !== undefined) debugController.setSession(sessionId, debugWorkspace) }, [sessionId,debugWorkspace])
  const setTabsIn=useCallback((id:string,update:Tab[]|((rows:Tab[])=>Tab[]))=>setGroups(current=>current.map(group=>group.id===id?{...group,tabs:typeof update==='function'?update(group.tabs):update}:group)),[])
  const deactivateConversationIn = useCallback((group: string) => {
    setConversationTab(current => current?.group === group && current.active ? { ...current, active: false } : current)
  }, [])
  const setActiveIn=useCallback((id:string,value:string|undefined)=>{
    setGroups(current=>current.map(group=>group.id===id?{...group,active:value}:group))
    if (value !== undefined) deactivateConversationIn(id)
  },[deactivateConversationIn])
  const setTabs=useCallback((update:Tab[]|((rows:Tab[])=>Tab[]))=>setTabsIn(focusedRef.current,update),[setTabsIn])
  const setActive=useCallback((value?:string)=>setActiveIn(focusedRef.current,value),[setActiveIn])
  const focusGroup=useCallback((id:string)=>{if(focusedRef.current!==id){focusedRef.current=id;setFocusedId(id)}},[])
  const [paneDrop,setPaneDrop]=useState<(PaneDropPosition & {group:string})|undefined>()
  const [tabDrop,setTabDrop]=useState<{group:string;index:number}|undefined>()
  // Latest drag handlers for the document capture listener; hook count stays stable
  // even when the component later returns early for settings or a missing session.
  const dragCaptureRef = useRef({ over: (_: DragEvent) => {}, drop: (_: DragEvent) => {} })
  // A cancelled drag (Esc) or a drop outside the panes never reaches the drop handler, and a
  // highlight left behind would then describe a position that is no longer true.
  useEffect(() => {
    const start = (event: globalThis.DragEvent) => {
      if ([CONVERSATION_DRAG_TYPE, TAB_DRAG_TYPE, ENTRY_DRAG_TYPE].some(type => event.dataTransfer?.types.includes(type))) document.body.setAttribute('data-dvw-editor-dragging', '')
    }
    const clear = () => {
      document.body.removeAttribute('data-dvw-editor-dragging')
      setPaneDrop(undefined); setTabDrop(undefined)
    }
    window.addEventListener('dragstart', start)
    window.addEventListener('dragend', clear)
    window.addEventListener('drop', clear, true)
    return () => {
      window.removeEventListener('dragstart', start)
      window.removeEventListener('dragend', clear); window.removeEventListener('drop', clear, true)
      document.body.removeAttribute('data-dvw-editor-dragging')
    }
  }, []);
  useEffect(() => {
    const insidePane = (event: globalThis.DragEvent) => paneAtPoint(
      Array.from(overlayRef.current?.querySelectorAll<HTMLElement>('.dvw-pane') ?? []),
      event.clientX, event.clientY,
    ) !== undefined
    const over = (event: globalThis.DragEvent) => {
      if (!insidePane(event)) return
      dragCaptureRef.current.over(event as unknown as DragEvent)
    }
    const drop = (event: globalThis.DragEvent) => {
      if (!insidePane(event)) return
      dragCaptureRef.current.drop(event as unknown as DragEvent)
    }
    document.addEventListener('dragover', over, true)
    document.addEventListener('drop', drop, true)
    return () => {
      document.removeEventListener('dragover', over, true)
      document.removeEventListener('drop', drop, true)
    }
  }, [])
  const [gitDiffStyle, setGitDiffStyle] = useState<GitDiffStyle>(() => localStorage.getItem('dvw:git-diff-style') === 'classic' ? 'classic' : 'ribbon')
  const [preferredDiffMode, setPreferredDiffMode] = useState<GitDiffMode | undefined>(() => {
    const saved = storedValue(GIT_DIFF_MODE_KEY)
    return saved === 'inline' || saved === 'split' ? saved : undefined
  })
  const [gitChangesView, setGitChangesView] = useState<GitChangesView>(() => storedValue('dvw:git-tree') === 'true' ? 'tree' : 'list')
  const [gitLineBlame, setGitLineBlame] = useState(() => localStorage.getItem('dvw:git-line-blame') !== 'false')
  const defaultDiffMode = gitDiffStyle === 'ribbon' ? 'split' : 'inline'
  const diffMode = preferredDiffMode ?? defaultDiffMode
  const selectDiffMode = (mode: GitDiffMode) => {
    setPreferredDiffMode(mode)
    try { localStorage.setItem(GIT_DIFF_MODE_KEY, mode) } catch { /* Browser privacy settings may deny storage. */ }
  }
  const [dshTabActive,setDshTabActive]=useState(hostDshPanelId!==undefined); const [dshTabId,setDshTabId]=useState<string|undefined>(hostDshPanelId); const dshPanelId=dshTabId; const [error,setError]=useState<string>(); const [panelHeight,setPanelHeight]=useState(260); const [sideWidth,setSideWidth]=useState(210); const [primarySideVisible,setPrimarySideVisible]=useState(()=>localStorage.getItem('dvw:primary-side-visible')!=='closed');const [statusVisible,setStatusVisible]=useState(()=>localStorage.getItem('dvw:status-bar-visible')!=='closed');const settingsNode=useSyncExternalStore(settingsHost.subscribe,settingsHost.getSnapshot);const settingsOpen=settingsNode!==undefined;const [chatWidth,setChatWidth]=useState(()=>clampChatWidth(Number(localStorage.getItem('dvw:dsh-chat-width'))||DSH_CHAT_DEFAULT_WIDTH));const [chatVisible,setChatVisible]=useState(()=>localStorage.getItem('dvw:dsh-chat-visible')!=='closed');const [outlineVisible,setOutlineVisible]=useState(()=>localStorage.getItem('dvw:outline')!=='closed');const [tsIntellisense,setTsIntellisense]=useState(tsIntellisenseEnabled);const [tsIndex,setTsIndex]=useState<{state:'idle'|'loading'|'ready'|'error';files?:number;truncated?:boolean;error?:string}>({state:'idle'});const [lspServers,setLspServers]=useState<LspServerStatus[]>([]);const [lspBusy,setLspBusy]=useState<string>();const [lspError,setLspError]=useState('');const lspManager=useRef<LspManager>(undefined);const lspDocuments=useRef<LspWorkspaceDocuments>(undefined)
  const [lspRuntime,setLspRuntime]=useState<Record<string,LspRuntimeStatus|undefined>>({})
  const [lspDiagnostics,setLspDiagnostics]=useState<Record<string,Problem[]>>({})
  const [builtinProblems,setBuiltinProblems]=useState<Problem[]>([])
  const [codeOutlineOpen,setCodeOutlineOpen]=useState(false)
  const [codeOutline,setCodeOutline]=useState<{path:string;symbols:languages.DocumentSymbol[]}>()
  const [pythonPath,setPythonPath]=useState('')
  const lspScope=useRef<{sessionId?:string;pythonPath:string}>({pythonPath:''})
  const lspRefresh=useRef(0)
  const lspMounted=useRef(true)
  const installedTypeScript=lspServers.some(server=>server.id==='typescript'&&server.installed)
  const [renamePreview,setRenamePreview]=useState<RenamePreviewFile[]>()
  const renameDecision=useRef<(apply:boolean)=>void>(undefined)
  const [pendingReference,setPendingReference]=useState<{resource:Uri;line?:number;column?:number}>()
  const problems=useMemo(()=>[...Object.values(lspDiagnostics).flat(),...builtinProblems],[lspDiagnostics,builtinProblems])
  lspScope.current={sessionId,pythonPath:pythonPath||lspServers.find(server=>server.id==='python')?.pythonPath||''}
const [fontSize,setFontSize]=useState(()=>{const saved=Math.round(Number(localStorage.getItem('dvw:font-size')));return Number.isFinite(saved)&&saved>=11&&saved<=20?saved:14});const [tabMenu,setTabMenu]=useState<{x:number;y:number;path:string}>()
  const [minimap,setMinimap]=useState(()=>storedValue('dvw:editor-minimap')!=='off')
  const [conversationNavigation,setConversationNavigation]=useState(()=>storedValue('dvw:conversation-navigation')!=='off')
  const nativeSidebar=useNativeSidebar(rightSidebar,sessionId,snapshot.visible)
  const dismissNativeSidebar=nativeSidebar.dismiss
  const browserRequest=useRef<AbortController>(undefined)
  const browserScope=useRef<AbortController>(undefined)
  const nativeSidebarRef=useRef(nativeSidebar);nativeSidebarRef.current=nativeSidebar
  useEffect(()=>{
    const scope=new AbortController();browserScope.current=scope
    return()=>{scope.abort();browserRequest.current?.abort()}
  },[browser,sessionId,snapshot.visible])
  const newBrowser=async(url?:string)=>{
    if(browser===undefined||sessionId===undefined)return
    onRestoreConversation?.()
    browserRequest.current?.abort();const request=new AbortController();browserRequest.current=request
    try{
      await browser.open(sessionId,request.signal,url)
      if(!request.signal.aborted&&!nativeSidebarRef.current.shown)nativeSidebarRef.current.toggle()
    }catch(error){if(!request.signal.aborted)setError(error instanceof Error?error.message:String(error))}
  }
  const [defaultBrowser,setDefaultBrowser]=useState<DefaultBrowser>(()=>localStorage.getItem(DEFAULT_BROWSER_KEY)==='system'?'system':'builtin')
  useEffect(()=>localStorage.setItem(DEFAULT_BROWSER_KEY,defaultBrowser),[defaultBrowser])
  const [openMode,setOpenMode]=useState<WorkbenchOpenMode>(()=>readOpenMode())
  const floating=openMode==='floating'
  const useConversationSidebar=useNativeConversationAvailable(nativeConversation)
  const sidebarConversation=useNativeConversation(nativeConversation, sessionId)
  const [conversationRequest,setConversationRequest]=useState<{sessionId: string; settled: boolean}>()
  const sidebarConversationShown=useConversationSidebar&&sidebarConversation!==undefined&&!dshTabActive
    &&(conversationRequest?.sessionId===sessionId||sidebarConversation.floating)
  useEffect(()=>{
    const request=(event:Event)=>{
      const detail=(event as CustomEvent<{sessionId:string}>).detail
      if(detail?.sessionId!==undefined)setConversationRequest({sessionId:detail.sessionId,settled:false})
    }
    window.addEventListener('dvw-workbench-native-conversation-request',request)
    return()=>window.removeEventListener('dvw-workbench-native-conversation-request',request)
  },[])
  const conversationFocus=useRef<{ sessionId: string; target: 'editor' | 'sidebar' }>(undefined)
  const presentNativeSidebar=nativeSidebar.present
  useLayoutEffect(()=>{
    if(snapshot.visible&&sidebarConversationShown&&!sidebarConversation.floating
      &&conversationRequest?.sessionId===sessionId)presentNativeSidebar()
  },[snapshot.visible,sidebarConversationShown,sidebarConversation,presentNativeSidebar,conversationRequest,sessionId])
  useEffect(()=>{
    if(!useConversationSidebar||!snapshot.visible||sessionId===undefined||dshTabActive||!nativeSidebar.ready)return
    try{
      if(conversationRequest?.sessionId===sessionId&&!conversationRequest.settled&&sidebarConversation!==undefined
        &&(sidebarConversation.floating||nativeSidebar.shown)){
        nativeConversation?.open(sessionId)
        setConversationRequest(current=>current?.sessionId===sessionId?{...current,settled:true}:current)
      }
    }catch(error){setError(error instanceof Error?error.message:String(error))}
  },[useConversationSidebar,snapshot.visible,sessionId,dshTabActive,nativeSidebar.ready,nativeSidebar.shown,conversationRequest,sidebarConversation,nativeConversation])
  useEffect(()=>{
    setConversationRequest(request=>request?.sessionId===sessionId&&snapshot.visible?request:undefined)
  },[sessionId,snapshot.visible])
  useEffect(()=>{
    if(!conversationRequest?.settled||sidebarConversation?.floating||nativeSidebar.shown)return
    // Focusing a sidebar tab can briefly replace its host column. Keep the
    // requested conversation authoritative until the dock has had time to settle.
    const timer=window.setTimeout(()=>setConversationRequest(current=>
      current?.sessionId===sessionId&&current?.settled?undefined:current),400)
    return()=>window.clearTimeout(timer)
  },[conversationRequest,nativeSidebar.shown,sidebarConversation?.floating])
  useEffect(()=>writeOpenMode(openMode),[openMode])
  const overlayRef=useRef<HTMLDivElement>(null)
  const [floatFullscreen,setFloatFullscreen]=useState(false)
  const ownsFullscreen=useRef(false)
  const [viewport,setViewport]=useState(viewportSize)
  const [floatRect,setFloatRect]=useState<FloatRect>(()=>readFloatRect(storedValue(FLOAT_RECT_KEY),viewportSize(),dshTitlebarHeight()))
  const [floatMax,setFloatMax]=useState(()=>readFloatMax(storedValue(FLOAT_MAX_KEY)))
  const editorHasContent=groups.some(group=>group.tabs.length>0)||dockedConversation!==undefined||dshPanelId!==undefined||snapshot.bottomPanel!==undefined
  const nativeLayout=fitNativeSidebarLayout({
    viewportWidth:floating&&!floatMax&&!floatFullscreen?floatRect.width-2:viewport.width,
    dockWidth:floating?0:nativeSidebar.width,sideWidth,chatWidth,minChatWidth:DSH_CHAT_MIN_WIDTH,
    chatVisible:chatVisible&&!dshTabActive&&dockedConversation===undefined,
    sideVisible:primarySideVisible,editorVisible:editorHasContent,
  })
  // A native dock without enough room should replace the resident conversation
  // only on the legacy fallback path. Closing the dock here also destroys the
  // native conversation surface that `showConversation` is about to request.
  const chatSuppressedBySidebar=!useConversationSidebar&&!sidebarConversationShown&&nativeSidebar.shown
    &&(nativeSidebar.fullscreen||floating||!nativeLayout.chatFits)
  const sideWidthLimit=Math.min(640,nativeLayout.sideLimit)
  const chatWidthLimit=nativeLayout.chatLimit
  const resizeSide = (width: number) => {
    setSideWidth(width === sideWidthLimit ? Math.max(sideWidth, width) : width)
  }
  const resizeChat = (width: number) => setChatWidth(width === chatWidthLimit ? Math.max(chatWidth, width) : width)
  useEffect(()=>{
    const sync=()=>{
      const active=ownsFullscreen.current&&document.fullscreenElement===document.body
      if(!active)ownsFullscreen.current=false
      setFloatFullscreen(active)
    }
    sync()
    document.addEventListener('fullscreenchange',sync)
    return ()=>{
      document.removeEventListener('fullscreenchange',sync)
      if(ownsFullscreen.current&&document.fullscreenElement===document.body)void document.exitFullscreen?.().catch(()=>{})
    }
  },[])
  useEffect(()=>{
    const reflow=()=>{
      setViewport(viewportSize())
      // The native title bar disappears while fullscreen, so remeasuring the inset
      // there would push the restored window under the traffic lights.
      if(ownsFullscreen.current&&document.fullscreenElement===document.body)return
      setFloatRect(current=>clampFloatRect(current,viewportSize(),dshTitlebarHeight()))
    }
    window.addEventListener('resize',reflow)
    return ()=>window.removeEventListener('resize',reflow)
  },[])
  const toggleFloatFullscreen=useCallback(async()=>{
    if(overlayRef.current===null)return
    try{
      if(document.fullscreenElement){
        if(ownsFullscreen.current&&document.fullscreenElement===document.body)await document.exitFullscreen()
        return
      }
      // DSH owns the docked pages outside the workbench tree. Fullscreen the
      // common ancestor so those pages remain interactive above the overlay.
      ownsFullscreen.current=true
      await document.body.requestFullscreen()
    }catch{
      ownsFullscreen.current=false
      setFloatMax(true);persistFloatMax(true)
    }
  },[])
  const resetFloatGeometry=()=>{
    const next=defaultFloatRect(viewportSize(),dshTitlebarHeight())
    setViewport(viewportSize())
    setFloatRect(next)
    persistFloatRect(next)
    setFloatMax(false)
    persistFloatMax(false)
  }
  const beginFloatGesture=(event:React.PointerEvent,mode:FloatGesture)=>{
    if(event.button!==0||floatMax||floatFullscreen)return
    event.preventDefault()
    const start=floatRect,startX=event.clientX,startY=event.clientY,top=dshTitlebarHeight()
    const target=event.currentTarget as HTMLElement
    try{target.setPointerCapture(event.pointerId)}catch{/* Synthetic pointer events may lack a pointerId. */}
    const move=(moveEvent:PointerEvent)=>setFloatRect(applyFloatGesture(mode,start,moveEvent.clientX-startX,moveEvent.clientY-startY,viewportSize(),top))
    const up=()=>{
      window.removeEventListener('pointermove',move)
      window.removeEventListener('pointerup',up)
      setFloatRect(current=>{persistFloatRect(current);return current})
    }
    window.addEventListener('pointermove',move)
    window.addEventListener('pointerup',up)
  }
  const openBrowserUrl=(url:string)=>{
    if(defaultBrowser==='system'||browser===undefined){window.open(url,'_blank','noopener,noreferrer');return}
    void newBrowser(url)
  }
  const openSiteFile=async(path:string)=>{
    if(sessionId===undefined)return
    const signal=browserScope.current?.signal
    try{
      const {url}=await api<{url:string}>('preview.site',{sessionId,path},signal)
      if(signal?.aborted)return
      openBrowserUrl(url)
    }catch(error){if(!signal?.aborted)setError(error instanceof Error?error.message:String(error))}
  }
  useEffect(()=>{if(!snapshot.visible)return;const open=()=>void newBrowser();window.addEventListener('dvw-browser-new',open);return()=>window.removeEventListener('dvw-browser-new',open)},[browser,sessionId,snapshot.visible])
  useEffect(()=>{
    const open=(event:Event)=>{const url=(event as CustomEvent<string>).detail;if(typeof url==='string'&&url!=='')openBrowserUrl(url)}
    window.addEventListener('dvw-open-external-url',open)
    return ()=>window.removeEventListener('dvw-open-external-url',open)
  },[defaultBrowser,browser,sessionId])
  const groupsRef=useRef(groups);groupsRef.current=groups
  const hasUnsavedSearchFile = useCallback((path: string) => groupsRef.current.some(group => group.tabs.some(tab => tab.path === path && tab.dirty)), [])
  const [searchFocus, setSearchFocus] = useState<{ replace: boolean }>()
  const searchNavigationPending = useRef(false)
  useEffect(() => {
    const focus = (event: Event) => {
      searchNavigationPending.current = workspace === undefined
      setPrimarySideVisible(true)
      setSearchFocus({ replace: (event as CustomEvent<boolean>).detail })
    }
    window.addEventListener('dvw-focus-search', focus)
    return () => window.removeEventListener('dvw-focus-search', focus)
  }, [workspace])

  const tabsRef=useRef(tabs);tabsRef.current=tabs
  // DSH unmounts its conversation while a global panel (Plugins…) is selected,
  // so the tab outlives the panel: opening a file hands the centre back to the
  // conversation, and clicking the tab re-selects the panel.
  const dshTabActiveRef=useRef(dshTabActive);dshTabActiveRef.current=dshTabActive
  const dshTabIdRef=useRef(dshTabId);dshTabIdRef.current=dshTabId
  const hostDshPanelIdRef=useRef(hostDshPanelId);hostDshPanelIdRef.current=hostDshPanelId
  const openDshPanelRef=useRef(onOpenDshPanel);openDshPanelRef.current=onOpenDshPanel
  const restoreConversationRef=useRef(onRestoreConversation);restoreConversationRef.current=onRestoreConversation
  const leaveDshPanel=useCallback(()=>{const wasActive=dshTabActiveRef.current;setDshTabActive(false);if(wasActive)restoreConversationRef.current?.()},[])
  const conversationTabGroup = dockedConversation?.group
  const requestConversationSidebar=useCallback(()=>{
    if(sessionId!==undefined)setConversationRequest({sessionId,settled:false})
  },[sessionId])
  const showConversation=useCallback(()=>{
    if(chatSuppressedBySidebar)dismissNativeSidebar()
    setDshTabActive(false)
    if(!useConversationSidebar)setChatVisible(true)
    if (conversationTabGroup !== undefined) {
      focusGroup(conversationTabGroup)
      setConversationTab(tab => tab && { ...tab, active: true })
    } else if(useConversationSidebar)requestConversationSidebar()
  },[chatSuppressedBySidebar,conversationTabGroup,dismissNativeSidebar,focusGroup,requestConversationSidebar,useConversationSidebar])
  const toggleConversation=useCallback(()=>{
    if(dshTabActiveRef.current&&dshTabIdRef.current!==undefined||chatSuppressedBySidebar||conversationTabGroup!==undefined){
      showConversation()
    }else setChatVisible(value=>!value)
  },[chatSuppressedBySidebar,conversationTabGroup,showConversation])
  const removeConversationTab=useCallback(()=>{
    const group=groups.find(row=>row.id===conversationTabGroup)
    if(group!==undefined&&group.tabs.length===0&&groups.length>1){
      const remaining=groups.filter(row=>row.id!==group.id)
      setGroups(remaining)
      setLayout(current=>removeGroup(current,group.id)??createLeaf(remaining[0]!.id))
      if(focusedRef.current===group.id)focusGroup(remaining[0]!.id)
    }
    setConversationTab(undefined)
  },[groups,conversationTabGroup,focusGroup])
  useLayoutEffect(()=>{
    if(snapshot.visible&&sidebarConversationShown&&conversationTabGroup!==undefined
      &&conversationFocus.current?.target!=='editor')removeConversationTab()
  },[snapshot.visible,sidebarConversationShown,conversationTabGroup,removeConversationTab])
  useEffect(() => { setConversationTab(undefined) }, [sessionId, cwd])
  const tabListRef=useRef<HTMLDivElement>(null)
  const workspaceRequests=useRef(new WorkspaceRequestScope());const loadedWorkspace=useRef<{cwd:string;name:string}>(undefined);const loadingTabs=useRef(new Map<string, symbol>())
  const dshDark = useDshDarkTheme()
  const [theme, setTheme] = useState<WorkbenchTheme>(() => {
    const saved = storedValue('dvw:theme')
    if (saved === 'white') return 'light'
    return saved === 'dark' || saved === 'light' || saved === 'eyecare' ? saved : 'dsh'
  })
  const [markdownView,setMarkdownView]=useState<MarkdownDefaultView>(()=>markdownDefaultView())
  const [reviewMode,setReviewMode]=useState<ReviewMode>(()=>{
    const saved=storedValue('dvw:ai-review-mode')
    return saved==='all'||saved==='latest'||saved==='none'
      ?saved
      :storedValue('dvw:ai-review')==='on'?'all':'none'
  })
  const reviewEnabled=reviewMode!=='none'
  const [reviewFollow,setReviewFollow]=useState(()=>storedValue('dvw:ai-review-follow')!=='off')
  const [reviewFollowing,setReviewFollowing]=useState(reviewFollow)
  const [reviewActiveId,setReviewActiveId]=useState<string>()
  const [reviewPageVisible,setReviewPageVisible]=useState(()=>document.visibilityState!=='hidden')
  const reviewController=useMemo(()=>sessionId===undefined||!reviewEnabled?undefined:new AiReviewController({sessionId,mode:reviewMode}),[sessionId,reviewEnabled,reviewMode])
  const [reviewSnapshot,setReviewSnapshot]=useState<AiReviewSnapshot>(()=>reviewController?.getSnapshot()??{changes:[],conflicts:{},busy:false,loading:false,working:false})
  const reviewFollowRef=useRef(false);reviewFollowRef.current=reviewFollowing
  const reviewSeenIds=useRef(new Set<string>())
  const reviewFollowCandidate=useRef<ReviewChange>(undefined)
  const reviewFollowTimer=useRef<ReturnType<typeof setTimeout>>(undefined)
  const reviewInteractionAt=useRef(Date.now())
  const reviewRunFollowRef=useRef<() => Promise<void>>(async()=>{})
  useEffect(()=>{localStorage.setItem('dvw:ai-review',reviewEnabled?'on':'off')},[reviewEnabled])
  useEffect(()=>localStorage.setItem('dvw:ai-review-mode',reviewMode),[reviewMode])
  useEffect(()=>{localStorage.setItem('dvw:ai-review-follow',reviewFollow?'on':'off')},[reviewFollow])
  useEffect(()=>setReviewFollowing(reviewFollow),[reviewFollow])
  useEffect(()=>{
    if(reviewController===undefined)return
    setReviewSnapshot(reviewController.getSnapshot())
    const unsubscribe=reviewController.subscribe(()=>setReviewSnapshot(reviewController.getSnapshot()))
    return()=>{unsubscribe();reviewController.dispose()}
  },[reviewController])
  useEffect(()=>{
    if(reviewController===undefined)return
    if(reviewEnabled&&snapshot.visible&&reviewPageVisible)reviewController.start()
    else reviewController.stop()
  },[reviewController,reviewEnabled,snapshot.visible,reviewPageVisible])
  useEffect(()=>{
    if(reviewEnabled)return
    try{localStorage.removeItem(`dvw:review:${sessionId??''}`)}catch{}
    setReviewSnapshot({changes:[],conflicts:{},busy:false,loading:false,working:false})
    setReviewActiveId(undefined)
  },[reviewEnabled,sessionId])
  useEffect(()=>{
    const visibility=()=>setReviewPageVisible(document.visibilityState!=='hidden')
    document.addEventListener('visibilitychange',visibility)
    return()=>document.removeEventListener('visibilitychange',visibility)
  },[])
  useEffect(()=>()=>{if(reviewFollowTimer.current!==undefined)clearTimeout(reviewFollowTimer.current)},[])
  const [commitDetail,setCommitDetail]=useState<CommitDetail>(()=>{const saved=localStorage.getItem('dvw:commit-detail');return saved==='concise'||saved==='detailed'?saved:'standard'})
  const [commitLanguage,setCommitLanguage]=useState<CommitLanguage>(()=>{const saved=localStorage.getItem('dvw:commit-language');return saved==='zh'||saved==='en'?saved:'auto'})
  const [commitModel,setCommitModel]=useState<CommitModelSelection|undefined>(()=>readStoredModel('dvw:commit-model'))
  const [commitModelConfigured,setCommitModelConfigured]=useState(()=>readStoredModel('dvw:commit-model')!==undefined)
  const [inlineCompletionMode, setInlineCompletionMode] = useState<InlineCompletionMode>(() => {
    const saved = storedValue('dvw:inline-completion-mode')
    return saved === 'manual' || saved === 'auto' ? saved : 'off'
  })
  const [inlineCompletionModel, setInlineCompletionModel] = useState(() => readStoredModel('dvw:inline-completion-model'))
  useEffect(() => {
    try {
      localStorage.setItem('dvw:inline-completion-mode', inlineCompletionMode)
      if (inlineCompletionModel === undefined) localStorage.removeItem('dvw:inline-completion-model')
      else localStorage.setItem('dvw:inline-completion-model', JSON.stringify(inlineCompletionModel))
    } catch { /* Browser privacy settings may deny storage. */ }
  }, [inlineCompletionMode, inlineCompletionModel])
  const completionCwd = workspace?.cwd
  const inlineCompletion = useMemo<InlineCompletionSettings | undefined>(() => {
    if (inlineCompletionMode === 'off' || sessionId === undefined || completionCwd === undefined || settingsOpen) return undefined
    return { mode: inlineCompletionMode, sessionId, cwd: completionCwd, model: inlineCompletionModel }
  }, [inlineCompletionMode, inlineCompletionModel, sessionId, completionCwd, settingsOpen])
  const [commitModels,setCommitModels]=useState<{status:'idle'|'loading'|'ready'|'error';models:CommitModelOption[];unavailable:CommitModelCatalog['unavailable'];defaultModel?:CommitModelSelection;error?:string}>({status:'idle',models:[],unavailable:[]})
  const commitModelsRequest=useRef(0)
  const commitModelsAbort=useRef<AbortController>(undefined)
  const refreshCommitModels=useCallback(async()=>{
    const request=++commitModelsRequest.current
    commitModelsAbort.current?.abort()
    const controller=commitModelsAbort.current=new AbortController()
    setCommitModels(current=>({...current,status:'loading',error:undefined}))
    try{
      const result=await api<unknown>('commit.models',sessionId===undefined?{}:{sessionId},controller.signal)
      if(result===null||typeof result!=='object'||Array.isArray(result)||!Array.isArray((result as Partial<CommitModelCatalog>).models)){
        throw new Error('DSH 返回的模型目录格式不正确')
      }
      const catalog=result as CommitModelCatalog
      const defaultModel=catalog.defaultModel===undefined?undefined:{provider:catalog.defaultModel.provider,model:catalog.defaultModel.model}
      if(request!==commitModelsRequest.current)return
      setCommitModels({status:'ready',models:catalog.models,unavailable:Array.isArray(catalog.unavailable)?catalog.unavailable:[],...(defaultModel===undefined?{}:{defaultModel})})
    }catch(error){
      if(request!==commitModelsRequest.current||controller.signal.aborted)return
      setCommitModels(current=>({...current,status:'error',error:error instanceof Error?error.message:String(error)}))
    }
  },[sessionId])
  useEffect(()=>{if(snapshot.visible||settingsOpen)void refreshCommitModels();else commitModelsAbort.current?.abort()},[snapshot.visible,settingsOpen,refreshCommitModels])
  useEffect(()=>()=>commitModelsAbort.current?.abort(),[])
  useEffect(()=>{
    if(commitModels.status!=='ready')return
    const defaultModel=commitModels.defaultModel
    const availableDefault=defaultModel!==undefined&&commitModels.models.some(model=>model.provider===defaultModel.provider&&model.model===defaultModel.model)?defaultModel:undefined
    if(!commitModelConfigured){setCommitModel(availableDefault);return}
    if(commitModel!==undefined){
      const selection=commitModel
      const available=commitModels.models.some(model=>model.provider===selection.provider&&model.model===selection.model)
      const providerUnavailable=commitModels.unavailable.some(provider=>provider.provider===selection.provider)
      if(available||providerUnavailable)return
    }
    setCommitModelConfigured(false)
    setCommitModel(availableDefault)
  },[commitModel,commitModelConfigured,commitModels])
  const colorScheme: WorkbenchColorScheme = theme === 'dsh' ? dshDark ? 'dark' : 'light' : theme
  const commitPreferences=useMemo<CommitMessagePreferences>(()=>({detail:commitDetail,language:commitLanguage}),[commitDetail,commitLanguage])
  useEffect(()=>localStorage.setItem('dvw:theme',theme),[theme])
  useEffect(()=>localStorage.setItem(MARKDOWN_DEFAULT_VIEW_KEY,markdownView),[markdownView])
  useEffect(()=>localStorage.setItem('dvw:commit-detail',commitDetail),[commitDetail])
  useEffect(()=>localStorage.setItem('dvw:commit-language',commitLanguage),[commitLanguage])
  useEffect(()=>{try{if(!commitModelConfigured)localStorage.removeItem('dvw:commit-model');else if(commitModel!==undefined)localStorage.setItem('dvw:commit-model',JSON.stringify(commitModel))}catch{/* Browser privacy settings may deny storage. */}},[commitModel,commitModelConfigured])
  const selectCommitModel=useCallback((value:CommitModelSelection|undefined)=>{setCommitModelConfigured(value!==undefined);setCommitModel(value)},[])
  useEffect(()=>{if(!snapshot.visible||theme==='dsh')return;const body=document.body;const root=document.documentElement;const wasDark=body.hasAttribute('data-ds-dark-theme');const previousColorScheme=root.style.colorScheme;body.toggleAttribute('data-ds-dark-theme',theme==='dark');root.style.colorScheme=theme==='dark'?'dark':'light';return()=>{body.toggleAttribute('data-ds-dark-theme',wasDark);if(previousColorScheme==='')root.style.removeProperty('color-scheme');else root.style.colorScheme=previousColorScheme}},[snapshot.visible,theme])
  useEffect(()=>localStorage.setItem('dvw:outline',outlineVisible?'open':'closed'),[outlineVisible])
  useEffect(()=>localStorage.setItem('dvw:dsh-chat-visible',chatVisible?'open':'closed'),[chatVisible])
  // A session created from DSH's own menu (including Creator mode) must land in the
  // conversation panel rather than leaving the workbench on the previous panel.
  const sessionIdRef=useRef(sessionId)
  const sessionHydrated=useRef(sessionId!==undefined)
  useEffect(()=>{
    if(!sessionHydrated.current){
      if(sessionId===undefined)return
      sessionIdRef.current=sessionId
      sessionHydrated.current=true
      return
    }
    if(sessionIdRef.current===sessionId)return
    sessionIdRef.current=sessionId
    if(sessionId===undefined)return
    setDshTabActive(false)
    if(snapshot.visible)setChatVisible(true)
  },[sessionId,snapshot.visible])
  useEffect(()=>localStorage.setItem('dvw:dsh-chat-width',String(Math.round(chatWidth))),[chatWidth])
  useEffect(()=>localStorage.setItem('dvw:primary-side-visible',primarySideVisible?'open':'closed'),[primarySideVisible])
  useEffect(()=>localStorage.setItem('dvw:status-bar-visible',statusVisible?'open':'closed'),[statusVisible])
  useEffect(()=>localStorage.setItem('dvw:git-diff-style',gitDiffStyle),[gitDiffStyle])
  useEffect(()=>{try{localStorage.setItem('dvw:git-tree',String(gitChangesView === 'tree'))}catch{/* Browser privacy settings may deny storage. */}},[gitChangesView])
  useEffect(()=>localStorage.setItem('dvw:git-line-blame',String(gitLineBlame)),[gitLineBlame])
  useEffect(()=>localStorage.setItem('dvw:font-size',String(fontSize)),[fontSize])
  useEffect(()=>{try{localStorage.setItem('dvw:editor-minimap',minimap?'on':'off')}catch{/* Browser privacy settings may deny storage. */}},[minimap])
  useEffect(()=>{try{localStorage.setItem('dvw:conversation-navigation',conversationNavigation?'on':'off')}catch{/* Browser privacy settings may deny storage. */}},[conversationNavigation])
  useEffect(()=>installConversationNavigation(conversationNavigation),[conversationNavigation])
  useEffect(()=>{
    if(hostDshPanelId!==undefined){setDshTabId(hostDshPanelId);setDshTabActive(true);return}
    // DSH's own navigation left the panel (for example the user clicked the
    // conversation). Release the tab instead of selecting the panel again: a
    // reopen here would fight the host and trap the user on the plugin page.
    if(dshTabActiveRef.current){setDshTabId(undefined);setDshTabActive(false)}
  },[hostDshPanelId])
  // The host only mounts its conversation while no global panel is selected, so
  // showing a file must hand the centre back; clicking the tab re-selects it.
  useEffect(()=>{
    if(dshTabActive||dshTabIdRef.current===undefined||hostDshPanelIdRef.current===undefined)return
    restoreConversationRef.current?.()
  },[dshTabActive])
  // Only a local activation (clicking the tab) asks DSH to select the panel
  // again. Host-driven changes must never bounce the centre back to the panel.
  useEffect(()=>{
    if(!dshTabActive)return
    const id=dshTabIdRef.current
    if(id===undefined||hostDshPanelIdRef.current===id)return
    openDshPanelRef.current?.(id)
  },[dshTabActive])
  useEffect(()=>{if(tabMenu===undefined)return;const close=()=>setTabMenu(undefined);const escape=(event:KeyboardEvent)=>{if(event.key==='Escape')close()};window.addEventListener('pointerdown',close);window.addEventListener('keydown',escape);return()=>{window.removeEventListener('pointerdown',close);window.removeEventListener('keydown',escape)}},[tabMenu])
  useEffect(() => {
    if (!snapshot.visible || openMode === 'floating') return
    document.body.setAttribute('data-dvw-workbench-active', '')
    return () => document.body.removeAttribute('data-dvw-workbench-active')
  }, [snapshot.visible, openMode])
  useEffect(()=>{if(!snapshot.visible)return;const onKey=(event:KeyboardEvent)=>{if(event.isComposing||!event.ctrlKey||!event.altKey||event.shiftKey||event.code!=='KeyB')return;event.preventDefault();toggleConversation()};window.addEventListener('keydown',onKey,true);return()=>window.removeEventListener('keydown',onKey,true)},[snapshot.visible,toggleConversation])
  useEffect(()=>{
    if(!floating||!snapshot.visible)return
    const onKey=(event:KeyboardEvent)=>{
      if(event.defaultPrevented||event.isComposing||event.repeat||event.altKey)return
      const toggle=event.key==='F11'||(event.ctrlKey&&event.metaKey&&!event.shiftKey&&event.code==='KeyF')
      if(!toggle)return
      event.preventDefault()
      event.stopPropagation()
      void toggleFloatFullscreen()
    }
    window.addEventListener('keydown',onKey,true)
    return ()=>window.removeEventListener('keydown',onKey,true)
  },[floating,snapshot.visible,toggleFloatFullscreen])
  useEffect(()=>{
    if((floating&&snapshot.visible)||!ownsFullscreen.current||document.fullscreenElement!==document.body)return
    void document.exitFullscreen?.().catch(()=>{})
  },[floating,snapshot.visible])
  const [conversationRoot, setConversationRoot] = useState<HTMLElement | null>(null)
  // Native-sidebar conversations and the resident workbench chat are independent
  // presentation slots. Once the native surface exists, references belong there
  // even during the short interval before the dock has finished expanding.
  const activeConversationRoot=useConversationSidebar&&dockedConversation===undefined
    &&(sidebarConversationShown||nativeSidebar.shown)
    ?sidebarConversation?.root
    :conversationRoot
  useEffect(() => synchronizeDshComposerSurfaces([conversationRoot, sidebarConversation?.root]), [
    conversationRoot,
    sidebarConversation?.root,
    sidebarConversationShown,
    snapshot.visible,
  ])
  useEffect(()=>{
    const request=conversationFocus.current
    if(request===undefined)return
    if(request.sessionId!==sessionId||!snapshot.visible){conversationFocus.current=undefined;return}
    const root=request.target==='sidebar'?sidebarConversation?.root:dockedConversation?.active&&!sidebarConversationShown?conversationRoot:null
    if(!root)return
    const frame=requestAnimationFrame(()=>{
      if(conversationFocus.current!==request)return
      conversationFocus.current=undefined
      findDshComposer(root)?.focus({preventScroll:true})
    })
    return()=>cancelAnimationFrame(frame)
  },[sessionId,snapshot.visible,sidebarConversation,sidebarConversationShown,conversationRoot,dockedConversation])
  const referenceTarget=useRef({ sessionId, visible: snapshot.visible, root: activeConversationRoot, strict: useConversationSidebar })
  referenceTarget.current={ sessionId, visible: snapshot.visible, root: activeConversationRoot, strict: useConversationSidebar }
  const conversationActionRef=useRef<(detail:{sessionId:string;action:string})=>void>(()=>{})
  useEffect(()=>{
    const action=(event:Event)=>{
      const detail=(event as CustomEvent<{sessionId:string;action:string}>).detail
      if(detail?.action==='open-editor')service.show('explorer')
      window.setTimeout(()=>conversationActionRef.current(detail),0)
    }
    window.addEventListener('dvw-workbench-conversation-action',action)
    return()=>window.removeEventListener('dvw-workbench-conversation-action',action)
  },[service])
  const [sshChat, setSshChat] = useState<{ session: string; status: SshChatStatus }>()
  const sshChatRevision = useRef(0)
  const sshChatStatus = sshChat?.session === sessionId ? sshChat?.status : undefined
  useEffect(() => {
    if (sessionId === undefined || !snapshot.visible) return
    const request = new AbortController()
    const refresh = () => {
      const revision = sshChatRevision.current
      void api<SshChatStatus>('ssh.chat.status', { sessionId }, request.signal).then(status => {
        if (!request.signal.aborted && revision === sshChatRevision.current && status) setSshChat({ session: sessionId, status })
      }).catch(() => undefined)
    }
    refresh()
    window.addEventListener('dvw-ssh-connections-changed', refresh)
    return () => {
      request.abort()
      window.removeEventListener('dvw-ssh-connections-changed', refresh)
    }
  }, [sessionId, snapshot.visible])
  const selectSshChat = useCallback(async (connectionId: string | null) => {
    if (sessionId === undefined) return
    const revision = ++sshChatRevision.current
    const status = await api<SshChatStatus>('ssh.chat.select', { sessionId, connectionId })
    if (revision === sshChatRevision.current) {
      sshChatRevision.current++
      setSshChat({ session: sessionId, status })
    }
  }, [sessionId])
  const pendingLocalDshInserts=useRef(new Map<string,number>())
  const addToDsh=useCallback((reference:DshDraftInsert)=>{
    const key=`${sessionId??''}\0${JSON.stringify(reference)}`
    const now=performance.now()
    const previous=pendingLocalDshInserts.current.get(key)
    if(previous!==undefined&&now-previous<250)return
    pendingLocalDshInserts.current.set(key,now)
    if(pendingLocalDshInserts.current.size>32)
      for(const [candidate,at] of pendingLocalDshInserts.current)
        if(now-at>=250)pendingLocalDshInserts.current.delete(candidate)
    const directReferences=typeof reference==='string'||'references' in reference
      ?undefined
      :Array.isArray(reference)?reference:[reference]
    const activeComposer=activeConversationRoot ? findDshComposer(activeConversationRoot) : null
    const visibleComposer=activeComposer?.getAttribute('contenteditable')==='true' ? activeComposer : undefined
    if(directReferences&&sessionId&&nativeConversationInput?.addReferences(sessionId,directReferences,visibleComposer)){
      // The official input shell is shared by every conversation surface. A
      // direct write avoids the resident/sidebar hand-off race and leaves the
      // left-hand conversation presentation untouched.
      const roots = [activeConversationRoot, conversationRoot, sidebarConversation?.root]
        .filter((root, index, all): root is HTMLElement =>
          root instanceof HTMLElement && root.isConnected && all.indexOf(root) === index)
      if (roots.length > 1) requestAnimationFrame(() => {
        const composerText = (root: HTMLElement) => {
          const composer = findDshComposer(root)
          return composer instanceof HTMLTextAreaElement ? composer.value : composer?.textContent ?? ''
        }
        const source = roots.find(root => directReferences.some(reference =>
          composerText(root).includes(reference.label))) ?? roots[0]
        if (source !== undefined) {
          for (const target of roots) if (target !== source) copyDshComposer(source, target)
        }
      })
      if(useConversationSidebar&&!sidebarConversationShown&&!nativeSidebar.shown)requestConversationSidebar()
      return
    }
    showConversation()
    let frames=0
    let guarded=false
    const attempt=async()=>{
      const target=referenceTarget.current
      if(!target.visible||target.sessionId!==sessionId)return
      if(target.root?.isConnected||!target.strict){
        if(!guarded&&target.root?.isConnected){
          const now=performance.now()
          const pending=pendingDshInserts.get(target.root)??new Map<string,number>()
          const previous=pending.get(key)
          if(previous!==undefined&&now-previous<250)return
          pending.set(key,now)
          if(pending.size>32)
            for(const [candidate,at] of pending)
              if(now-at>=250)pending.delete(candidate)
          pendingDshInserts.set(target.root,pending)
          guarded=true
        }
        if(await insertIntoDshComposer(reference,target.root?.isConnected?target.root:undefined))return
      }
      if(++frames<60)requestAnimationFrame(()=>void attempt())
      else alert('DSH 对话输入框当前不可用，请先选择会话或等待当前回复结束。')
    }
    requestAnimationFrame(()=>void attempt())
  },[activeConversationRoot,conversationRoot,nativeConversationInput,nativeSidebar.shown,requestConversationSidebar,showConversation,sidebarConversation?.root,sidebarConversationShown,sessionId,useConversationSidebar])
  const localChatTarget = useRef(sshChatStatus?.target)
  localChatTarget.current = sshChatStatus?.target
  const addLocalReferences = useCallback((references: DshDraftInsert) => {
    if (localChatTarget.current !== undefined) {
      setError('当前 DSH 对话指向 SSH 工作区。请切换到本地工作区再添加本地文件。')
      return
    }
    addToDsh(references)
  }, [addToDsh])
  const addReferenceToDsh = useCallback((path: string, options: DshReferenceOptions) => {
    const remote = remoteFileParts(path)
    if (remote === undefined) {
      addLocalReferences([dshReferenceInsert(path, options)])
      return
    }
    if (!sshChatStatus?.available) {
      setError('当前 DSH 未启用 SSH 对话工具。')
      return
    }
    if (sshChatStatus.target !== undefined && sshChatStatus.target.id !== remote.connectionId) {
      setError('请先在 DSH 输入框上方选择此文件所在的 SSH 工作区。')
      return
    }
    if (sshChatStatus.connected && sshChatStatus.target?.id === remote.connectionId) {
      addToDsh(dshReferenceInsert(remote.remotePath, options))
      return
    }
    void selectSshChat(remote.connectionId).then(() => {
      addToDsh(dshReferenceInsert(remote.remotePath, options))
    }).catch(error => setError(error instanceof Error ? error.message : String(error)))
  }, [addToDsh, addLocalReferences, selectSshChat, sshChatStatus])
  const addEntriesToDsh = useCallback((entries: readonly Pick<FileEntry, 'path' | 'kind'>[]) => {
    addLocalReferences(entries.map(entry => dshReferenceInsert(entry.path, { directory: entry.kind === 'directory' })))
  }, [addLocalReferences])
  const askAboutTerminalSelection = async (text: string) => {
    if (!workspace || !sessionId) return
    const locations = terminalFileLocations(text, workspace.cwd)
    const paths = [...new Set(locations.map(location => location.path))]
    const revision = sshChatRevision.current
    const existing = new Set(paths.length
      ? await api<string[]>('fs.existingFiles', { sessionId, paths }, AbortSignal.timeout(3000), { retry: false }).catch(() => [])
      : [])
    const target = referenceTarget.current
    if (!target.visible || target.sessionId !== sessionId || sshChatRevision.current !== revision) return
    const references = new Map<string, ReturnType<typeof dshReferenceInsert>>()
    for (const { path, line } of locations) {
      if (!existing.has(path)) continue
      const chip = dshReferenceInsert(path, { lines: { startLine: line, endLine: line } })
      references.set(chip.ref, chip)
    }
    addLocalReferences({ text, references: [...references.values()] })
  }
  const askAboutProblem = ({ path, marker }: Problem) => {
    const { startLineNumber, startColumn, endLineNumber, source, message } = marker
    const location = `${path}:${startLineNumber}:${startColumn}`
    addLocalReferences({
      text: `${location}${source ? ` [${source}]` : ''}\n${message}`,
      references: [dshReferenceInsert(path, { lines: { startLine: startLineNumber, endLine: endLineNumber } })],
    })
  }
  const openForWorkspace=(path:string,line?:number,column?:number,highlight?:string,focusOnReveal=true,endLine?:number)=>{
    // HTML is a page, not source: hand it to the configured browser so its assets resolve.
    if(line===undefined&&!path.startsWith('diff:')&&/\.html?$/i.test(path)){void openSiteFile(path);return}
    const target = focusedRef.current
    const reveal = { line, endLine, column, highlight, focusOnReveal }
    setGroups(current => {
      const document = current.flatMap(group => group.tabs).find(tab => tab.path === path && tab.loaded)
      return current.map(group => {
        if (group.id !== target) return group
        const existing = group.tabs.find(tab => tab.path === path)
        if (existing !== undefined) {
          return { ...group, tabs: group.tabs.map(tab => tab === existing
            ? { ...tab, ...reveal, preview: line === undefined ? tab.preview : false }
            : tab) }
        }
        const tab = { ...(document ?? unloadedTab(path)), instance: Symbol(path), ...reveal }
        return { ...group, tabs: [...group.tabs, { ...tab, preview: line === undefined ? tab.preview : false }] }
      })
    })
    leaveDshPanel()
    setActiveIn(target, path)
  }
  const groupsBeforeDraftRestore = useRef<EditorGroup[]>(undefined)

  useEffect(() => {
    // The pending write still owns the outgoing session/workspace and must run before reset.
    persistWorkspace.current?.()
    if (sessionId === undefined) return
    // Switching sessions inside one workspace must keep the explorer, tabs and layout as they are.
    if (loadedWorkspace.current !== undefined && loadedWorkspace.current.cwd === cwd) {
      workspaceRequests.current.begin()
      loadingTabs.current.clear()
      try {
        const drafts = readWorkspaceDrafts(sessionId, cwd)
        if (drafts.size === 0) return
        groupsBeforeDraftRestore.current = groupsRef.current
        setGroups(current => {
          const opened = new Set(current.flatMap(group => group.tabs.map(tab => tab.path)))
          const missing = [...drafts.values()].filter(tab => !opened.has(tab.path))
          const target = focusedRef.current
          return current.map(group => {
            const restored = group.tabs.map(tab => {
              const draft = drafts.get(tab.path)
              if (draft === undefined) return tab
              return { ...tab, ...draft, instance: tab.instance, preview: tab.preview, external: draft.external || (tab.loaded && tab.revision !== draft.revision) }
            })
            const tabs = group.id === target ? [...restored, ...missing] : restored
            return { ...group, tabs, active: group.active ?? tabs[0]?.path }
          })
        })
      } catch { setError('无法读取会话草稿。') }
      return
    }
    loadedWorkspace.current = undefined
    const epoch = workspaceRequests.current.begin()
    const cleared = resetWorkspaceDocuments<Tab>()
    loadingTabs.current.clear(); setWorkspace(undefined); setTabs(cleared.tabs)
    tabsRef.current = cleared.tabs; focusedRef.current = 'pane-1'; setFocusedId('pane-1'); setGroups([{ id: 'pane-1', tabs: cleared.tabs, active: cleared.active }]); setLayout(createLeaf('pane-1')); setError(cleared.error)
    const controller = new AbortController()
    const load = async () => {
      try {
          const value = await api<{ cwd: string; name: string }>('workspace', { sessionId }, controller.signal)
          if (!workspaceRequests.current.isCurrent(epoch)) return
          setWorkspace(value);loadedWorkspace.current=value
          let restored: Tab[] = []
          let selected: string | undefined
          try {
            const parsed = JSON.parse(localStorage.getItem(`dvw:${value.cwd}`) ?? '{}') as { view?: WorkbenchView; paths?: string[]; active?: string; panelHeight?: number; sideWidth?: number }
            if (parsed.view && service.getSnapshot().visible && !searchNavigationPending.current) service.show(parsed.view)
            searchNavigationPending.current = false
            if (typeof parsed.panelHeight === 'number') setPanelHeight(parsed.panelHeight)
            if (typeof parsed.sideWidth === 'number') setSideWidth(Math.max(PRIMARY_SIDE_MIN_WIDTH, Math.min(640, Math.round(parsed.sideWidth))))
            restored = restoreTabPaths(parsed.paths ?? []); selected = parsed.active
            const savedLayout = (parsed as { layout?: unknown }).layout
            const savedGroups = (parsed as { groups?: Array<{ id?: string; paths?: string[]; active?: string }> }).groups
            const drafts = readWorkspaceDrafts(sessionId, value.cwd)
            const withDrafts = (rows: Tab[]): Tab[] => rows.map(row => drafts.get(row.path) ?? row)
            if (Array.isArray(savedGroups) && savedGroups.length > 0) {
              // A saved pane layout owns both the tabs and the actives; the flat `paths`/`active`
              // above are only the legacy single-pane shape and must not overwrite the first pane.
              const rebuilt: EditorGroup[] = savedGroups.map((row, index) => ({
                id: typeof row.id === 'string' && row.id !== '' ? row.id : `pane-${index + 1}`,
                tabs: withDrafts(restoreTabPaths(Array.isArray(row.paths) ? row.paths.filter((item): item is string => typeof item === 'string') : [])),
                active: typeof row.active === 'string' ? row.active : undefined,
              }))
              focusedRef.current = rebuilt[0]!.id; setFocusedId(rebuilt[0]!.id)
              setLayout(normalizeLayout(savedLayout, rebuilt.map(row => row.id), rebuilt[0]!.id))
              const opened = new Set(rebuilt.flatMap(group => group.tabs.map(tab => tab.path)))
              const first = rebuilt[0]!
              first.tabs.push(...[...drafts.values()].filter(tab => !opened.has(tab.path)))
              first.active ??= first.tabs[0]?.path
              setGroups(rebuilt)
            } else {
              for (const tab of drafts.values()) restored = [...restored.filter(row => row.path !== tab.path), tab]
              setTabs(restored)
              setActive(restored.some(tab => tab.path === selected) ? selected : restored.at(-1)?.path)
            }
            // The visible-pane effect loads only each active tab; other restored tabs stay lazy.
          } catch { /* Invalid saved state must not prevent opening the workspace. */ }
          return
      } catch (error) {
        if (controller.signal.aborted || !workspaceRequests.current.isCurrent(epoch)) return
        setError(String(error))
      }
    }
    void load()
    return () => { controller.abort(); loadingTabs.current.clear(); workspaceRequests.current.invalidate(epoch) }
  }, [sessionId, cwd])
  // Drafts are serialised whole, so typing schedules one write instead of one per
  // keystroke; the pending write is flushed when the page hides or the workbench unmounts.
  const persistWorkspace = useRef<() => void>(undefined)
  useEffect(() => {
    // A switch renders once with the old workspace; never persist it under the incoming session.
    if (!workspace || workspace !== loadedWorkspace.current || sessionId === undefined) return
    if (groupsBeforeDraftRestore.current === groups) return
    groupsBeforeDraftRestore.current = undefined
    const persist = () => {
      persistWorkspace.current = undefined
      try {
        const savedGroups = groups.map(group => {
          const paths = group.tabs.filter(tab => tab.referenceUri === undefined && !tab.path.startsWith('diff:')).map(tab => tab.path)
          const referenceActive = group.tabs.some(tab => tab.path === group.active && tab.referenceUri !== undefined)
          return { id: group.id, paths, active: referenceActive ? paths.at(-1) : group.active }
        })
        const savedActive = savedGroups.find(group => group.id === focusedId)
        localStorage.setItem(`dvw:${workspace.cwd}`, JSON.stringify({
          view: snapshot.view, paths: savedActive?.paths ?? [], active: savedActive?.active,
          panelHeight, sideWidth, layout, groups: savedGroups,
        }))
        // A carried draft remains visible until edited, while its saved copy stays with its owner.
        const drafts = new Map(groups.flatMap(group => group.tabs).filter(tab => tab.dirty && tab.draftSession === sessionId).map(tab => [tab.path, tab]))
        writeWorkspaceDrafts(sessionId, workspace.cwd, drafts)
      } catch { setError('无法保存工作区草稿，请在离开页面前保存文件。') }
    }
    persistWorkspace.current = persist
    const timer = setTimeout(persist, 300)
    return () => clearTimeout(timer)
  }, [workspace, sessionId, snapshot.view, focusedId, panelHeight, sideWidth, layout, groups])
  useEffect(() => {
    const flush = () => persistWorkspace.current?.()
    window.addEventListener('pagehide', flush)
    return () => { window.removeEventListener('pagehide', flush); flush() }
  }, [])
  useEffect(() => {
    if (!snapshot.visible) return
    if (typeof requestIdleCallback !== 'function') { const timer = setTimeout(preloadMonaco, 200); return () => clearTimeout(timer) }
    const handle = requestIdleCallback(preloadMonaco, { timeout: 2000 })
    return () => cancelIdleCallback(handle)
  }, [snapshot.visible])
  const openTabPaths = workspace === undefined ? '' : groups.flatMap(group => group.tabs).filter(tab => !tab.path.startsWith('diff:')).map(tab => tab.referenceUri ?? editorModelUri(workspace.cwd,tab.path)).join('\0')
  // Watch the files the user opened, even when their directory is collapsed.
  useEffect(() => { window.dispatchEvent(new CustomEvent('dvw-watch-tabs')) }, [openTabPaths])
  useEffect(() => {
    if (workspace !== undefined) retainEditorModels(openTabPaths === '' ? [] : openTabPaths.split('\0'))
  }, [workspace, openTabPaths])
  const loadTab = useCallback((path: string, groupId = focusedRef.current) => {
    if (sessionId === undefined) return
    const epoch = workspaceRequests.current.current()
    // The read may finish after the user moved to another pane; keep writing to the pane that asked.
    const token = Symbol(path)
    const key = tabLoadKey(groupId, path)
    loadingTabs.current.set(key, token)
    const current = () => workspaceRequests.current.isCurrent(epoch) && loadingTabs.current.get(key) === token
    const documentPreview = documentPreviewKind(path)
    const image = /\.(?:avif|bmp|gif|ico|jpe?g|png|svg|webp)$/i.test(path)
    if (documentPreview !== undefined || image) {
      const url = isRemoteFileUri(path)
        ? remotePreviewUrl(sessionId, path)
        : `/dsh-vscode/file?sessionId=${encodeURIComponent(sessionId)}&path=${encodeURIComponent(path)}&v=${Date.now()}`
      if (url === undefined) {
        setError('SSH 文件路径无效，无法预览')
        loadingTabs.current.delete(key)
        return
      }
      setTabsIn(groupId, rows => rows.map(row => row.path === path ? { ...row, loaded: true, ...(image ? { imageUrl: url } : { documentPreview, documentUrl: url }) } : row))
      loadingTabs.current.delete(key); return
    }
    void withTimeout(api<FileDocument>('fs.read', { sessionId, path }), 12000, `读取 ${path}`).then(doc => {
      if (!current()) return
      if (doc.binary || doc.tooLarge) {
        setTabsIn(groupId, rows => rows.map(row => row.path === path ? { ...row, loaded: true, ...(row.dirty ? {} : { binary: doc.binary, tooLarge: doc.tooLarge }), external: true } : row)); return
      }
      setTabsIn(groupId, rows => rows.map(row => {
        if (row.path !== path) return row
        if (row.dirty && row.draft !== doc.content) return { ...row, external: row.revision !== doc.revision }
        return { ...row, ...doc, draft: doc.content, loaded: true, dirty: false, external: false }
      }))
    }).catch(error => {
      if (!current()) return
      if (isRemoteFileUri(path) && error instanceof ApiError && error.code === 'ssh-disconnected') {
        const connectionId = remoteFileParts(path)?.connectionId
        setGroups(current => current.map(group => {
          const tabs = group.tabs.filter(tab => tab.dirty || (tab.path !== path
            && !(connectionId !== undefined && remoteFileParts(tab.path)?.connectionId === connectionId)))
          return tabs.length === group.tabs.length
            ? group
            : { ...group, tabs, active: tabs.some(tab => tab.path === group.active) ? group.active : tabs.at(-1)?.path }
        }))
        return
      }
      const tab = groupsRef.current.find(group => group.id === groupId)?.tabs.find(row => row.path === path)
      if (tab === undefined) return
      const message = error instanceof ApiError && error.code === 'not-found'
        ? `找不到文件 ${path}，它可能已被移动或删除。`
        : error instanceof Error ? error.message : String(error)
      if (tab.loaded === false) {
        setTabsIn(groupId, rows => rows.map(row => row.path === path ? { ...row, loadError: message } : row))
      } else {
        setError(message)
      }
    })
      .finally(() => { if (current()) loadingTabs.current.delete(key) })
  }, [sessionId])
  const closeChangedDiffTabs = useCallback((paths?: string[]) => {
    // Git diffs are point-in-time snapshots. Once the index or worktree changes,
    // keeping the old snapshot would contradict the refreshed SCM state.
    setGroups(current => current.map(group => {
      const tabs = group.tabs.filter(tab => {
        if (!tab.path.startsWith('diff:') || tab.path.startsWith('diff:commit:') || tab.diffSourcePath === undefined) return true
        return paths !== undefined && !paths.some(path => tab.diffSourcePath === path || tab.diffSourcePath!.startsWith(`${path}/`))
      })
      return tabs.length === group.tabs.length
        ? group
        : { ...group, tabs, active: tabs.some(tab => tab.path === group.active) ? group.active : tabs.at(-1)?.path }
    }))
  }, [])
  useEffect(() => {
    const changed = (event: Event) => {
      const paths = (event as CustomEvent<string[] | null>).detail
      closeChangedDiffTabs(paths ?? undefined)
    }
    window.addEventListener('dvw-files-changed', changed)
    return () => window.removeEventListener('dvw-files-changed', changed)
  }, [closeChangedDiffTabs])
  const refreshChangedTabs = useCallback((paths?: string[]) => {
    window.dispatchEvent(new CustomEvent('dvw-files-changed', { detail: paths }))
    for (const group of groupsRef.current) for (const tab of group.tabs) {
      if (tab.referenceUri!==undefined || tab.path.startsWith('diff:') || tab.loaded === false) continue
      if (paths === undefined || paths.some(path => tab.path === path || tab.path.startsWith(`${path}/`))) loadTab(tab.path, group.id)
    }
  }, [loadTab])
  const askFileToDsh = (path: string, lines?: DshLineRange) => {
    if (hasUnsavedSearchFile(path)) {
      setError(`${path} 有未保存更改。请先保存，再询问 AI。`)
      openPath(path)
      return
    }
    addReferenceToDsh(path, { lines })
  }
  useEffect(() => {
    if (!snapshot.visible || sessionId === undefined || workspace === undefined) return
    const query = new URLSearchParams({ sessionId })
    const ws = openWorkbenchWebSocket(`/dsh-vscode/ws/files?${query.toString()}`)
    if (ws === undefined) return
    let closed = false
    // Everything currently visible: the root, the expanded directories and the open files.
    let watchPaths: string[] = ['']
    let watchVersion = 0
    // The explorer owns the expanded set; the tabs own the open files. Both feed one manifest.
    let expandedDetail: string[] = getWatchExpanded()
    // onopen refreshes everything once; the first ready reply would only repeat that work.
    let firstReadyPending = true
    const sendWatch = () => {
      // Test doubles and older shells may expose a socket without send(); never assume it.
      if (closed || ws.readyState !== WebSocket.OPEN || typeof ws.send !== 'function') return
      ws.send(JSON.stringify({ type: 'watch', version: ++watchVersion, paths: watchPaths }))
    }
    const syncWatch = (detail?: string[]) => {
      if (detail !== undefined) expandedDetail = detail
      const open = groupsRef.current.flatMap(group => group.tabs).filter(tab => !tab.path.startsWith('diff:')).map(tab => tab.path)
      watchPaths = mergeWatchPaths(expandedDetail, open)
      sendWatch()
    }
    const onWatchPaths = (event: Event) => {
      const detail = (event as CustomEvent<string[]>).detail
      syncWatch(Array.isArray(detail) ? detail : getWatchExpanded())
    }
    // Opening or closing a tab changes the set of individually watched files.
    const onWatchTabs = () => syncWatch()
    const refresh = (paths?: string[]) => {
      if (closed) return
      refreshChangedTabs(paths)
    }
    ws.addEventListener('open', () => {
      refresh()
      window.addEventListener('dvw-watch-paths', onWatchPaths)
      window.addEventListener('dvw-watch-tabs', onWatchTabs)
      // The first open has nothing to catch up on; a later one always does.
      // A later open means notifications were missed; re-read what is visible.
      if (watchRetry > 0) window.dispatchEvent(new CustomEvent('dvw-files-reload'))
      // Never reset the expanded set here: the explorer may be unmounted and unable to re-send it.
      firstReadyPending = true
      syncWatch(getWatchExpanded())
    })
    ws.addEventListener('message', event => {
      try { const value = JSON.parse(String(event.data)) as { type?: string; paths?: string[]; added?: string[] }; if (value.type === 'files.ready') {
        setWatchSkipped(Array.isArray((value as { skipped?: Array<{ path: string; reason: string }> }).skipped) ? (value as { skipped: Array<{ path: string; reason: string }> }).skipped : [])
        if (!firstReadyPending && Array.isArray(value.added) && value.added.length > 0) refresh(value.added)
        firstReadyPending = false
        return
      } if (Array.isArray(value.paths) && value.paths.every(path => typeof path === 'string')) refresh(value.paths) } catch { /* Ignore invalid notifications. */ }
    })
    let retryTimer: ReturnType<typeof setTimeout> | undefined
    ws.addEventListener('close', () => {
      if (closed) return
      // A dropped socket silently stops every notification; reconnect and resend the manifest.
      retryTimer = setTimeout(() => setWatchRetry(value => value + 1), nextRetryDelay(watchRetry))
    })
    return () => { closed = true; clearTimeout(retryTimer); window.removeEventListener('dvw-watch-paths', onWatchPaths); window.removeEventListener('dvw-watch-tabs', onWatchTabs); ws.close() }
  }, [snapshot.visible, sessionId, workspace, refreshChangedTabs, watchRetry])
  useEffect(() => {
    if (!snapshot.visible || sessionId === undefined || workspace === undefined) return
    for (const group of groups) {
      const tab = group.tabs.find(row => row.path === group.active)
      if (tab?.loaded === false && tab.loadError === undefined && !loadingTabs.current.has(tabLoadKey(group.id, tab.path))) loadTab(tab.path, group.id)
    }
  }, [snapshot.visible, sessionId, workspace, groups, loadTab])
  useEffect(() => {
    const list = tabListRef.current
    const selected = list?.querySelector<HTMLElement>('.dvw-tab[data-active="true"]')
    if (list === null || selected === null || selected === undefined) return
    const listRect = list.getBoundingClientRect()
    const tabRect = selected.getBoundingClientRect()
    const left = tabScrollLeft(list.scrollLeft, listRect, tabRect)
    // A newly selected, already-visible tab must cancel any previous reveal.
    scrollNavigationLeft(list, left)
  }, [active, tabs.length])
  const open=(path:string,line?:number,column?:number,highlight?:string,focusOnReveal=true,endLine?:number)=>{if(sessionId!==undefined)openForWorkspace(path,line,column,highlight,focusOnReveal,endLine)}
  // Stable handlers let the memoised side views skip re-rendering while the editor types.
  const openRef=useRef(open);openRef.current=open
  const openPath=useCallback((path:string,line?:number,column?:number,highlight?:string,focusOnReveal=true)=>openRef.current(path,line,column,highlight,focusOnReveal),[])
  const openSourceFromView=useCallback((path:string)=>openPath(path,1,1),[openPath])
  const [switcherOpen,setSwitcherOpen]=useState(false);const [switcherChoices,setSwitcherChoices]=useState<WorkspaceChoice[]>([]);const [switcherBusy,setSwitcherBusy]=useState(false);const [switcherError,setSwitcherError]=useState<string>()
  const openSwitcher=useCallback(()=>{setSwitcherError(undefined);setSwitcherChoices(navigation?.choices(sessionId)??[]);setSwitcherOpen(true)},[navigation,sessionId])
  useEffect(()=>{
    if(!switcherOpen||!navigation)return
    const refresh=()=>setSwitcherChoices(navigation.choices(sessionId))
    const unsubscribe=navigation.subscribe(refresh)
    refresh()
    return unsubscribe
  },[switcherOpen,navigation,sessionId])
  const showConversationAfterSwitch=useCallback(()=>{setSwitcherOpen(false);setDshTabActive(false);setChatVisible(true)},[])
  const switchSession=useCallback((id:string)=>{
    if(navigation?.openSession(id,sessionId))return showConversationAfterSwitch()
    setSwitcherChoices(navigation?.choices(sessionId)??[])
    setSwitcherError('该会话已归档或暂不可用，请选择其他会话。')
  },[navigation,sessionId,showConversationAfterSwitch])
  const newSession=useCallback((workspaceId?:string)=>{
    const target=workspaceId??navigation?.choices(sessionId).find(choice=>choice.sessions.some(session=>session.id===sessionId))?.id
    if(navigation?.startSession(target)===true)showConversationAfterSwitch()
  },[navigation,sessionId,showConversationAfterSwitch])
  const enterWorkspace=useCallback((id:string)=>{navigation?.openWorkspace(id);setSwitcherOpen(false)},[navigation])
  const createWorkspace=useCallback(async()=>{
    if(sessionId===undefined)return
    setSwitcherBusy(true);setSwitcherError(undefined)
    try{
      const result=await api<{opened:boolean;workspace?:{id:string}}>('workspace.open',{sessionId})
      if(!result.opened){setSwitcherBusy(false);return}
      const id=result.workspace?.id
      // The client store receives the new workspace asynchronously; wait briefly so "enter" resolves it.
      for(let attempt=0;attempt<12&&navigation!==undefined;attempt++){
        const choices=navigation.choices(sessionId);setSwitcherChoices(choices)
        if(choices.some(choice=>choice.id===id))break
        await new Promise(resolve=>setTimeout(resolve,250))
      }
      if(id!==undefined)navigation?.openWorkspace(id)
      setSwitcherOpen(false)
    }catch(error){setSwitcherError(error instanceof Error?error.message:String(error))}
    finally{setSwitcherBusy(false)}
  },[navigation,sessionId])
  const workspaceRoot = workspace?.cwd
  useEffect(()=>{
    if(workspaceRoot===undefined)return
    try{setPythonPath(localStorage.getItem(`dvw:python:${workspaceRoot}`)??'')}catch{}
  },[workspaceRoot])
  const changePythonPath=useCallback((value:string)=>{
    if(workspaceRoot===undefined)return
    const next=value.trim()
    setPythonPath(next)
    try{localStorage.setItem(`dvw:python:${workspaceRoot}`,next)}catch{}
  },[workspaceRoot])
  const effectivePythonPath=lspScope.current.pythonPath
  useEffect(()=>{lspManager.current?.restart('python')},[effectivePythonPath])

  const refreshLsp=useCallback(async()=>{
    if(sessionId===undefined)return
    const revision=++lspRefresh.current
    try{
      const list=await api<LspServerStatus[]>('lsp.status',{sessionId})
      if(lspMounted.current&&revision===lspRefresh.current){setLspServers(list);setLspError('')}
    }catch(error){if(lspMounted.current&&revision===lspRefresh.current)setLspError(String(error))}
  },[sessionId])
  const changeLsp=useCallback(async(id:string,action:'install'|'uninstall')=>{
    if(sessionId===undefined)return
    ++lspRefresh.current
    setLspBusy(id)
    setLspError('')
    try{
      const list=await api<LspServerStatus[]>(`lsp.${action}`,{sessionId,id})
      if(lspMounted.current){++lspRefresh.current;setLspServers(list)}
    }catch(error){if(lspMounted.current)setLspError(error instanceof Error?error.message:String(error))}
    finally{if(lspMounted.current)setLspBusy(undefined)}
  },[sessionId])
  const refreshLspAction=useCallback(()=>{void refreshLsp()},[refreshLsp])
  const changeLspAction=useCallback((id:string,action:'install'|'uninstall')=>{void changeLsp(id,action)},[changeLsp])
  const restartLspAction=useCallback((id:string)=>lspManager.current?.restart(id),[])
  useEffect(()=>{
    lspMounted.current=true
    return()=>{lspMounted.current=false;++lspRefresh.current}
  },[])
  useEffect(()=>{if(snapshot.visible&&workspaceRoot!==undefined)void refreshLsp()},[snapshot.visible,workspaceRoot,refreshLsp])
  useEffect(()=>{
    if(workspaceRoot===undefined)return
    return()=>{
      lspManager.current?.dispose()
      lspManager.current=undefined
      lspDocuments.current?.dispose()
      lspDocuments.current=undefined
      renameDecision.current?.(false)
    }
  },[workspaceRoot])
  const previewRename=useCallback((files:RenamePreviewFile[],token:CancellationToken):Promise<boolean>=>{
    if(token.isCancellationRequested||!lspMounted.current)return Promise.resolve(false)
    renameDecision.current?.(false)
    return new Promise(resolve=>{
      let cancellation:{dispose():void}|undefined
      const finish=(apply:boolean)=>{
        cancellation?.dispose()
        renameDecision.current=undefined
        if(lspMounted.current)setRenamePreview(undefined)
        resolve(apply)
      }
      renameDecision.current=finish
      cancellation=token.onCancellationRequested(()=>finish(false))
      if(renameDecision.current!==finish){cancellation.dispose();return}
      setRenamePreview(files)
    })
  },[])
  useEffect(()=>{if(!snapshot.visible)renameDecision.current?.(false)},[snapshot.visible])
  useEffect(()=>{
    if(sessionId===undefined||workspaceRoot===undefined||(!snapshot.visible&&lspManager.current===undefined))return
    if(lspManager.current===undefined&&!lspServers.some(server=>server.installed))return
    let cancelled=false
    void loadMonaco().then(monaco=>{
      if(cancelled)return
      lspDocuments.current??=new LspWorkspaceDocuments(
        monaco,workspaceRoot,()=>lspScope.current.sessionId,
        path=>groupsRef.current.flatMap(group=>group.tabs).find(tab=>tab.path===path&&tab.loaded!==false),
        (doc,draft)=>setGroups(current=>{
          let found=false
          const next=current.map(group=>({...group,tabs:group.tabs.map(tab=>{
            if(tab.path!==doc.path)return tab
            found=true
            return {...tab,draft,dirty:tab.external===true||draft!==tab.content,draftSession:lspScope.current.sessionId}
          })}))
          if(found||draft===doc.content)return next
          return next.map(group=>group.id===focusedRef.current
            ? {...group,tabs:[...group.tabs,{...doc,instance:Symbol(doc.path),draft,dirty:true,loaded:true,draftSession:lspScope.current.sessionId}]}
            : group)
        }),
        uri=>groupsRef.current.some(group=>group.tabs.some(tab=>tab.referenceUri===uri||workspacePathFromModel(workspaceRoot,uri)===tab.path)),
      )
      const documents=lspDocuments.current
      lspManager.current??=new LspManager(monaco,sessionId,workspaceRoot,{
        loadModel:(uri,readExternal)=>documents.load(uri,readExternal),
        trackWorkspaceEdits:files=>documents.trackEdits(files),
        retainEditModels:uris=>documents.retainEditModels(uris),
        previewRename,
        onStatus:(id,status)=>{if(lspMounted.current)setLspRuntime(current=>({...current,[id]:status}))},
        onDiagnostics:(id,uri,markers)=>{
          const path=workspacePathFromModel(workspaceRoot,uri)
          if(path===undefined||!lspMounted.current)return
          const key=`${id}\0${uri}`
          setLspDiagnostics(current=>{
            if(markers.length===0&&!(key in current))return current
            const next={...current}
            if(markers.length===0)delete next[key]
            else next[key]=markers.map(marker=>({path,marker}))
            return next
          })
        },
        configuration:section=>{
          const interpreter=lspScope.current.pythonPath
          if(section==='python')return interpreter===''?{}:{pythonPath:interpreter}
          if(section==='python.analysis')return {autoImportCompletions:true}
          return undefined
        },
      })
      lspManager.current.sync(lspServers,sessionId)
    }).catch(error=>{if(!cancelled)setLspError(String(error))})
    return()=>{cancelled=true}
  },[snapshot.visible,sessionId,workspaceRoot,lspServers,previewRename])
  useEffect(()=>{try{localStorage.setItem(TS_INTELLISENSE_KEY,tsIntellisense?'on':'off')}catch{}},[tsIntellisense])
  const hasTextTabs = groups.some(group => group.tabs.some(tab => tab.loaded && !tab.documentPreview && !tab.imageUrl))
  // Definition and reference jumps land in workbench tabs for every language, including LSP servers
  // that are independent of Monaco's built-in TypeScript index.
  useEffect(()=>{
    if(!snapshot.visible||sessionId===undefined||workspace===undefined)return
    if (!hasTextTabs) return
    let cancelled=false;let disposable:{dispose():void}|undefined;let markers:{dispose():void}|undefined
    void loadMonaco().then(monaco=>{
      if(cancelled)return
      const cwd=workspace.cwd
      disposable=monaco.editor.registerEditorOpener({openCodeEditor:(_source,resource,selection)=>{
        const path=workspacePathFromModel(cwd,resource.toString())
        const position=selection===undefined?undefined:'startLineNumber' in selection
          ?{line:selection.startLineNumber,column:selection.startColumn}:{line:selection.lineNumber,column:selection.column}
        if(path!==undefined){openPath(path,position?.line,position?.column);return true}
        if(resource.scheme!=='file'||monaco.editor.getModel(resource)===null)return false
        setPendingReference({resource,line:position?.line,column:position?.column})
        return true
      }})
      const refreshMarkers=()=>{
        const problems:Problem[]=[]
        for(const marker of monaco.editor.getModelMarkers?.({})??[]){
          if(marker.owner.startsWith('lsp:'))continue
          const path=workspacePathFromModel(cwd,marker.resource.toString())
          if(path!==undefined)problems.push({path,marker})
        }
        setBuiltinProblems(problems)
      }
      markers=monaco.editor.onDidChangeMarkers?.(refreshMarkers)
      refreshMarkers()
    }).catch(error => { if (!cancelled) setError(String(error)) })
    return()=>{cancelled=true;disposable?.dispose();markers?.dispose();setBuiltinProblems([])}
  },[snapshot.visible,sessionId,workspace,openPath,hasTextTabs])
  useEffect(()=>{
    if(sessionId===undefined||workspace===undefined)return
    const cwd=workspace.cwd
    // Not installed: never load Monaco just for this, only release an index a previous install built.
    if(!tsIntellisense||installedTypeScript){if(window.monaco!==undefined)disposeTypeScriptProject(window.monaco);setTsIndex({state:'idle'});return}
    const existing=typeScriptProjectStatus(cwd)
    if(existing!==undefined)setTsIndex(current=>current.state==='ready'&&current.files===existing.files&&current.truncated===existing.truncated?current:{state:'ready',...existing})
    if(!snapshot.visible)return
    let cancelled=false
    let changed: ((event: Event) => void) | undefined
    const start=(monaco:Awaited<ReturnType<typeof loadMonaco>>)=>{
      if(cancelled)return
      if(existing===undefined)setTsIndex({state:'loading'})
      changed=(event:Event)=>{const paths=(event as CustomEvent<string[]|undefined>).detail;if(Array.isArray(paths))void refreshIndexedFiles(monaco,sessionId,cwd,paths)}
      window.addEventListener('dvw-files-changed',changed)
      void indexTypeScriptProject(monaco,sessionId,cwd).then(result=>{if(!cancelled)setTsIndex({state:'ready',...result})}).catch(error=>{if(!cancelled)setTsIndex({state:'error',error:error instanceof Error?error.message:String(error)})})
    }
    if(window.monaco!==undefined)start(window.monaco)
    else void loadMonaco().then(start).catch(error => { if (!cancelled) setTsIndex({state:"error",error:String(error)}) })
    return()=>{cancelled=true;if(changed!==undefined)window.removeEventListener('dvw-files-changed',changed)}
  },[snapshot.visible,sessionId,workspace,tsIntellisense,installedTypeScript])
  useEffect(()=>()=>{if(window.monaco!==undefined)disposeTypeScriptProject(window.monaco)},[])
  useEffect(()=>{
    if(pendingReference===undefined)return
    setPendingReference(undefined)
    const {resource,line,column}=pendingReference
    const model=window.monaco?.editor.getModel(resource)
    if(model==null)return
    const uri=resource.toString()
    const path=`lsp:${uri}`
    const content=model.getValue()
    const tab={...unloadedTab(path),referenceUri:uri,title:resource.path.split('/').at(-1),content,draft:content,loaded:true,line,column,focusOnReveal:true}
    leaveDshPanel()
    setTabs(rows=>rows.some(row=>row.path===path)?rows.map(row=>row.path===path?{...row,line,column}:row):[...rows,tab])
    setActive(path)
  },[pendingReference,leaveDshPanel,setTabs,setActive])
  useEffect(()=>{
    if(!snapshot.visible)return
    const keydown=(event:KeyboardEvent)=>{
      if((event.metaKey||event.ctrlKey)&&event.shiftKey&&!event.altKey&&event.code==='KeyM'){
        event.preventDefault()
        event.stopPropagation()
        service.toggleBottomPanel('problems')
      }
    }
    window.addEventListener('keydown',keydown,true)
    return()=>window.removeEventListener('keydown',keydown,true)
  },[service,snapshot.visible])
  const pendingHunks = useRef(new Set<string>())
  const applyGitHunk = async (tab: Tab, index: number) => {
    const target = tab.gitTarget
    const staging = tab.diff?.staging
    if (!sessionId || !target || !staging || !staging.hunks[index] ||
      staging.mode !== target.mode || isRemoteFileUri(target.path)) return
    const epoch = workspaceRequests.current.current()
    const { path, repository } = target
    const key = JSON.stringify([epoch, repository, path])
    if (pendingHunks.current.has(key)) throw new Error('正在处理此文件的差异块。')
    pendingHunks.current.add(key)
    try {
      const action = staging.mode === 'staged' ? 'hunk.unstage' : 'hunk.stage'
      const fresh = await api<GitDiff>('git.action', {
        sessionId, repository, action, path, value: JSON.stringify([staging.revision, String(index)]),
      })
      if (!workspaceRequests.current.isCurrent(epoch)) return
      const diff = scopeGitDiff(fresh, repository)
      setGroups(current => current.map(group => {
        const tabs = group.tabs.flatMap(row => {
          if (row.gitTarget?.repository !== repository || row.gitTarget?.path !== path) return [row]
          // Changing the index invalidates both sides. Retain the refreshed view in place,
          // and drop the opposite snapshot or a view with no differences left.
          if (row.gitTarget.mode !== target.mode) return []
          if (row.diff?.staging?.revision !== staging.revision) return [row]
          if (!diff.diff) return []
          return [{ ...row, diff, content: diff.diff, draft: diff.diff, size: diff.diff.length }]
        })
        return { ...group, tabs, active: tabs.some(row => row.path === group.active) ? group.active : tabs.at(-1)?.path }
      }))
    } finally {
      pendingHunks.current.delete(key)
      if (workspaceRequests.current.isCurrent(epoch)) {
        window.dispatchEvent(new CustomEvent('dvw-git-index-changed', { detail: { sessionId, repository } }))
      }
    }
  }
  const openCommitPreview=useCallback(({commit,path,repository}:GitCommitPreview,title?:string,sourcePath=path)=>{
    const key=`commit-file:${JSON.stringify([repository,commit,path])}`
    const params=new URLSearchParams({sessionId:sessionId??'',path,commit})
    if (repository !== undefined) params.set('repository',repository)
    const url=`/dsh-vscode/file?${params}`
    const image=IMAGE_PREVIEW_FILE.test(path)
    const documentPreview=documentPreviewKind(path)
    setTabs(rows=>[...rows.filter(row=>row.path!==key),{path:key,title:title??path.split('/').at(-1)??path,content:'',draft:'',revision:commit,size:0,dirty:false,loaded:true,binary:false,tooLarge:false,diffSourcePath:sourcePath,imageUrl:image?url:undefined,documentPreview,documentUrl:documentPreview===undefined?undefined:url}])
    leaveDshPanel();setActive(key)
  },[sessionId,leaveDshPanel])
  const openDiff=useCallback((path:string,diff:GitDiff|undefined,title?:string,diffSourcePath?:string,preview?:GitCommitPreview,gitTarget?:GitDiffTarget)=>{const key=`diff:${path}`;const source=diffSourcePath??path
    // Previewable documents open like VS Code's PDF/Office editors, including versions from commit history.
    if(preview!==undefined&&isPreviewDocumentPath(preview.path)){openCommitPreview(preview,title,source);return}
    if(diff===undefined)return
    if(isPreviewDocumentPath(source)&&!path.startsWith('commit:')){openPath(source);return}const binary=isBinaryDiffPath(source)||diff.original.includes('\0')||diff.modified.includes('\0')||/^Binary files .* differ$/m.test(diff.diff);setTabs(rows=>[...rows.filter(row=>row.path!==key),{path:key,title,content:diff.diff,draft:diff.diff,revision:'',size:diff.diff.length,binary,tooLarge:false,dirty:false,diff:binary?undefined:diff,diffSourcePath:source,gitTarget}]);leaveDshPanel();setActive(key)},[openPath,openCommitPreview,leaveDshPanel])
  useEffect(()=>{
    const listener=(event:Event)=>{
      const detail=(event as CustomEvent<string|{sessionId?:string;path?:string;line?:number;endLine?:number}>).detail
      if(typeof detail==='string'){void open(detail);return}
      if(detail?.sessionId!==undefined&&detail.sessionId!==sessionId)return
      // Debug adapters report absolute paths; tabs and the explorer speak workspace-relative ones.
      if (typeof detail?.path !== 'string' || detail.path === '') return
      const target = event.type === 'dvw-open-generated-file' ? sshChatStatus?.target : undefined
      if (target !== undefined) {
        if (!sshChatStatus?.connected) { setError('SSH 对话目标已断开。'); return }
        const path = relativeToWorkspace(target.root, detail.path)
        if (path.startsWith('/') || path.split('/').includes('..')) { setError('该引用不在当前 SSH 工作区内。'); return }
        void open(remoteFileUri(target.id, path), detail.line, undefined, undefined, true, detail.endLine)
      } else void open(relativeToWorkspace(workspace?.cwd, detail.path), detail.line, undefined, undefined, true, detail.endLine)
    }
    window.addEventListener('dvw-open-workspace-path',listener)
    window.addEventListener('dvw-open-generated-file',listener)
    return()=>{window.removeEventListener('dvw-open-workspace-path',listener);window.removeEventListener('dvw-open-generated-file',listener)}
  },[sessionId,workspace?.cwd,sshChatStatus])
  type SaveJob = { epoch: number; next?: Tab; instances: Set<symbol | undefined> }
  const savingTabs = useRef(new Map<string, SaveJob>())
  const cancelTabLoads = useCallback((path: string) => {
    const suffix = `\0${path}`
    for (const key of loadingTabs.current.keys()) if (key.endsWith(suffix)) loadingTabs.current.delete(key)
  }, [])
  const movingPaths = useRef(new Set<string>())
  const renameWorkspaceEntry = useCallback(async (path: string, nextPath: string) => {
    if (!sessionId || !workspace) throw new Error('请先打开工作区。')
    const epoch = workspaceRequests.current.current()
    const affected = (file: string) => isPathWithin(file, path) || isPathWithin(file, nextPath)
    if ([...savingTabs.current.keys()].some(affected) || [...movingPaths.current].some(parent =>
      affected(parent) || isPathWithin(path, parent) || isPathWithin(nextPath, parent))) {
      throw new Error('文件正在保存或移动，请稍后重试。')
    }
    if (groupsRef.current.some(group => group.tabs.some(tab => isPathWithin(tab.path, nextPath)))) {
      throw new Error('目标路径已在编辑器中打开，请先检查并关闭对应标签。')
    }
    movingPaths.current.add(path)
    movingPaths.current.add(nextPath)
    try {
      await api('fs.rename', { sessionId, path, nextPath })
      if (!workspaceRequests.current.isCurrent(epoch)) return
      const remap = (value: string) => remapPath(value, path, nextPath)
      const owners = new Set<string>()
      for (const group of groupsRef.current) for (const tab of group.tabs) {
        if (!isPathWithin(tab.path, path)) continue
        cancelTabLoads(tab.path)
        if (tab.dirty && tab.draftSession && tab.draftSession !== sessionId) owners.add(tab.draftSession)
      }
      // A draft carried from another session is persisted under its original owner.
      for (const owner of owners) {
        try {
          const drafts = readWorkspaceDrafts(owner, workspace.cwd)
          for (const [old, draft] of [...drafts]) {
            const target = remap(old)
            if (target === old || drafts.has(target)) continue
            drafts.delete(old)
            drafts.set(target, { ...draft, path: target })
          }
          writeWorkspaceDrafts(owner, workspace.cwd, drafts)
        } catch { setError('文件已改名，但无法更新原会话的草稿路径。') }
      }
      setGroups(current => current.map(group => ({
        ...group,
        active: group.active && remap(group.active),
        tabs: group.tabs.map(tab => {
          const target = remap(tab.path)
          if (target === tab.path || tab.referenceUri) return tab
          // Rebuild preview URLs and switch file type when an extension changed.
          if (!tab.dirty && (tab.imageUrl || tab.documentPreview || tab.binary || tab.tooLarge ||
            tab.path.split('/').at(-1) !== target.split('/').at(-1))) return unloadedTab(target)
          return { ...tab, path: target, loadError: undefined }
        }),
      })))
      window.dispatchEvent(new CustomEvent('dvw-files-changed', { detail: [path, nextPath] }))
    } finally {
      movingPaths.current.delete(path)
      movingPaths.current.delete(nextPath)
    }
  }, [sessionId, workspace, cancelTabLoads])
  const save = async (tab: Tab) => {
    if (sessionId === undefined || tab.referenceUri !== undefined) return
    const epoch = workspaceRequests.current.current()
    const { path } = tab
    if ([...movingPaths.current].some(parent => isPathWithin(path, parent))) {
      setError('文件正在移动，请在移动完成后重新保存。')
      return
    }
    const pending = savingTabs.current.get(path)
    if (pending?.epoch === epoch) {
      if (!pending.instances.has(tab.instance) && !groupsRef.current.some(group =>
        group.tabs.some(row => row.path === path && pending.instances.has(row.instance)))) {
        setError('此文件上一次保存尚未完成，请稍后核对文件并重新保存。')
        return
      }
      pending.instances.add(tab.instance)
      // Snapshot only explicit save requests. An undo can also request the pre-save content.
      pending.next = tab
      return
    }
    if (!tab.dirty) return
    const instances = new Set(groupsRef.current.flatMap(group => group.tabs)
      .filter(row => row.path === path).map(row => row.instance))
    const job: SaveJob = { epoch, instances }
    savingTabs.current.set(path, job)
    let requested = tab
    let revision = tab.revision
    try {
      for (;;) {
        cancelTabLoads(path)
        const doc = await api<FileDocument>('fs.save', { sessionId, path, content: requested.draft, revision })
        if (workspace && requested.draftSession && requested.draftSession !== sessionId) {
          try {
            const owner = requested.draftSession
            const drafts = readWorkspaceDrafts(owner, workspace.cwd)
            const saved = drafts.get(path)
            if (saved?.draft === requested.draft && saved.revision === requested.revision) {
              drafts.delete(path)
              writeWorkspaceDrafts(owner, workspace.cwd, drafts)
            }
          } catch { /* A recovery copy may remain after a successful save. */ }
        }
        if (!workspaceRequests.current.isCurrent(epoch)) return
        cancelTabLoads(path)
        if (workspaceRoot !== undefined && window.monaco !== undefined && !isRemoteFileUri(path)) {
          const uri = window.monaco.Uri.parse(projectModelPath(workspaceRoot, path)).toString()
          lspManager.current?.saved(uri, doc.content)
        }
        setGroups(current => {
          if (!current.some(group => group.tabs.some(row => row.path === path && instances.has(row.instance)))) return current
          return current.map(group => ({
            ...group,
            tabs: group.tabs.map(row => row.path === path
              ? { ...row, ...doc, path, draft: row.draft, dirty: row.draft !== doc.content, external: false }
              : row),
          }))
        })
        const next = job.next
        if (!next || next.draft === doc.content) return
        if (!groupsRef.current.some(group => group.tabs.some(row => row.path === path && instances.has(row.instance)))) return
        requested = next
        job.next = undefined
        revision = doc.revision
      }
    } catch (error) {
      if (!workspaceRequests.current.isCurrent(epoch)) return
      if (error instanceof ApiError && error.code === 'revision-conflict') {
        setGroups(current => current.map(group => ({ ...group, tabs: group.tabs.map(row =>
          row.path === path && instances.has(row.instance) ? { ...row, external: true, dirty: true } : row) })))
        setError(`${path} 已在磁盘上更改，未覆盖磁盘内容。请核对当前草稿后再处理。`)
      } else setError(String(error))
    } finally {
      if (savingTabs.current.get(path) === job) savingTabs.current.delete(path)
    }
  }
  const reloadExternal = async (tab: Tab) => {
    const { path } = tab
    if (!sessionId || !tab.dirty || !tab.external || savingTabs.current.has(path)) return
    if (!window.confirm(`重新载入 ${path} 的磁盘版本？所有分屏中这个文件的未保存更改都将丢弃。`)) return
    setError(undefined)
    const epoch = workspaceRequests.current.current()
    try {
      const doc = await api<FileDocument>('fs.read', { sessionId, path })
      if (!workspaceRequests.current.isCurrent(epoch) || savingTabs.current.has(path)) return
      if (doc.binary || doc.tooLarge) throw new Error('磁盘文件已无法作为文本打开，当前草稿已保留。')
      cancelTabLoads(path)
      setGroups(current => {
        // The user can continue typing, move the file or close it while the read is in flight.
        const open = current.flatMap(group => group.tabs).filter(row => row.path === path)
        if (!open.some(row => row.instance === tab.instance) ||
          open.some(row => row.draft !== tab.draft || row.revision !== tab.revision)) return current
        return current.map(group => ({ ...group, tabs: group.tabs.map(row => row.path !== path ? row :
          { ...row, ...doc, path, draft: doc.content, dirty: false, external: false, loaded: true }) }))
      })
    } catch (error) {
      if (workspaceRequests.current.isCurrent(epoch)) setError(String(error))
    }
  }
  const updateDraft = (path: string, draft: string) => {
    setGroups(current => {
      const source = current.flatMap(group => group.tabs).find(tab => tab.path === path && tab.loaded)
      if (source === undefined) return current
      return current.map(group => {
        const tab = group.tabs.find(row => row.path === path)
        if (tab === undefined || tab.draft === draft && tab.loaded) return group
        return {
          ...group,
          tabs: group.tabs.map(row => row === tab ? {
            ...row, content: source.content, revision: source.revision, size: source.size, loaded: true,
            loadError: undefined, draft, dirty: source.external === true || draft !== source.content, draftSession: sessionId,
          } : row),
        }
      })
    })
  }
  const close=(tab:Tab)=>closeInGroup(focusedRef.current,tab)
  const closeAll=()=>{const dirty=tabs.filter(tab=>tab.dirty);if(dirty.length>0&&!confirm(`有 ${dirty.length} 个文件包含未保存更改，确定全部关闭？`))return;loadingTabs.current.clear();setTabs([]);setActive(undefined);if(dockedConversation?.group===focusedRef.current)returnConversation();setError(undefined);setTabMenu(undefined)}
  const removeTabs=(targets:Tab[],verb:string)=>{if(targets.length===0)return;const dirty=targets.filter(tab=>tab.dirty).length;if(dirty>0&&!confirm(`有 ${dirty} 个文件包含未保存更改，确定${verb}？`))return;const paths=new Set(targets.map(tab=>tab.path));for(const path of paths)loadingTabs.current.delete(tabLoadKey(focusedRef.current,path));const remaining=tabsRef.current.filter(tab=>!paths.has(tab.path));setTabs(remaining);if(active!==undefined&&paths.has(active))setActive(remaining.at(-1)?.path);if(remaining.length===0&&dockedConversation?.group===focusedRef.current)setConversationTab(current=>current&&{...current,active:true});setTabMenu(undefined)}
  const activeTab=tabs.find(tab=>tab.path===active)
  const debugPath = activeTab?.loaded && !isRemoteFileUri(activeTab.path) && !activeTab.binary && !activeTab.tooLarge && !activeTab.path.startsWith('diff:') &&
    activeTab.referenceUri === undefined && !activeTab.documentPreview && !activeTab.imageUrl ? activeTab.path : undefined
  useEffect(() => { debugController.setActive(debugPath) }, [debugPath])
  const outlineServer=activeTab===undefined?undefined:languageServerIdForPath(activeTab.path,lspServers)
  const outlinePath=outlineServer!==undefined&&lspRuntime[outlineServer]?.state==='ready'&&activeTab?.loaded&&!isRemoteFileUri(activeTab.path)&&activeTab.diff===undefined&&activeTab.referenceUri===undefined
    ?activeTab.path:undefined
  const outlineDraft=activeTab?.draft
  useEffect(()=>{
    if(!snapshot.visible||snapshot.view!=='explorer'||!primarySideVisible||!codeOutlineOpen||outlinePath===undefined||workspaceRoot===undefined)return
    const controller=new AbortController()
    let cancel:(()=>void)|undefined
    const timer=setTimeout(()=>{
      const monaco=window.monaco
      const manager=lspManager.current
      if(monaco===undefined||manager===undefined)return
      const uri=monaco.Uri.parse(projectModelPath(workspaceRoot,outlinePath))
      const token={
        get isCancellationRequested(){return controller.signal.aborted},
        onCancellationRequested(listener:(event:unknown)=>void){
          const abort=()=>listener(undefined)
          controller.signal.addEventListener('abort',abort,{once:true})
          cancel=()=>controller.signal.removeEventListener('abort',abort)
          return {dispose:cancel}
        },
      }
      void manager.documentSymbols(uri,token).then(symbols=>{
        if(!controller.signal.aborted)setCodeOutline({path:outlinePath,symbols})
      }).catch(()=>{})
    },220)
    return()=>{clearTimeout(timer);controller.abort();cancel?.()}
  },[snapshot.visible,snapshot.view,primarySideVisible,codeOutlineOpen,outlinePath,outlineDraft,workspaceRoot,lspRuntime])

  // Files the workbench cannot render fall back to the desktop's own file handlers.
  const unsupportedTab=activeTab!==undefined&&(activeTab.binary||activeTab.tooLarge)&&!activeTab.path.startsWith('diff:')
    ?{path:activeTab.path,label:activeTab.binary?'该格式文件暂时无法预览':`文件超过 5 MiB：${activeTab.path}`}
    :undefined
  const reviewByPath=useMemo(()=>{
    const map=new Map<string,ReviewChange[]>()
    for(const change of reviewSnapshot.changes){const list=map.get(change.path);if(list===undefined)map.set(change.path,[change]);else list.push(change)}
    return map
  },[reviewSnapshot.changes])
  const reviewFiles=useMemo(()=>[...reviewByPath].map(([path,changes])=>({path,count:changes.length})).sort((left,right)=>left.path.localeCompare(right.path)),[reviewByPath])
  const rejectReviewIn=async(groupId:string,tab:Tab,ids:string[])=>{
    if(reviewController===undefined||ids.length===0)return
    if(tab.dirty){setError('文件存在未保存的手动修改，请先处理后再撤销');return}
    if(reviewSnapshot.busy||reviewSnapshot.working)return
    setError(undefined)
    try{
      const result=await reviewController.reject(tab.path,ids)
      setReviewActiveId(undefined)
      if(result.deleted)closeInGroup(groupId,tab)
      window.dispatchEvent(new CustomEvent('dvw-files-changed',{detail:[tab.path]}))
    }catch(cause){setError(cause instanceof Error?cause.message:String(cause))}
  }
  const keepReview=(ids:string[])=>{if(reviewController!==undefined)void reviewController.keep(ids)}
  const keepAllReview=()=>keepReview(reviewSnapshot.changes.map(change=>change.id))
  const rejectAllReview=async()=>{
    if(reviewController===undefined||reviewSnapshot.changes.length===0)return
    if(reviewSnapshot.busy||reviewSnapshot.working)return
    const paths=[...new Set(reviewSnapshot.changes.map(change=>change.path))]
    const dirtyPaths=new Set(groupsRef.current.flatMap(group=>group.tabs.filter(tab=>tab.dirty).map(tab=>tab.path)))
    const dirty=paths.find(path=>dirtyPaths.has(path))
    if(dirty!==undefined){setError(`${dirty} 存在未保存的手动修改，请先处理后再撤销`);return}
    setError(undefined)
    try{
      for(const path of paths){
        const result=await reviewController.reject(path)
        if(result.deleted){
          setGroups(current=>current.map(group=>({...group,tabs:group.tabs.filter(tab=>tab.path!==path),active:group.active===path?group.tabs.filter(tab=>tab.path!==path).at(-1)?.path:group.active})))
        }
      }
      setReviewActiveId(undefined)
      window.dispatchEvent(new CustomEvent('dvw-files-changed',{detail:paths}))
    }catch(cause){setError(cause instanceof Error?cause.message:String(cause))}
  }
  const Panel=panels.find(panel=>panel.id===snapshot.bottomPanel)?.component
  const Terminal=panels.find(panel=>panel.id==='terminal')?.component
  const SSHRemoteTerminal=panels.find(panel=>panel.id==='ssh-terminal')?.component
  const terminalAvailable=Terminal!==undefined
  const [retainedTerminalSession,setRetainedTerminalSession]=useState<string>()
  const [retainedSshTerminalSession,setRetainedSshTerminalSession]=useState<string|undefined>(()=>snapshot.bottomPanel==='ssh-terminal'?sessionId:undefined)
  const terminalSelected=snapshot.bottomPanel==='terminal'
  const sshTerminalSelected=snapshot.bottomPanel==='ssh-terminal'
  useEffect(()=>{
    if(terminalSelected)setRetainedTerminalSession(sessionId)
    else if(snapshot.bottomPanel===undefined)setRetainedTerminalSession(undefined)
  },[sessionId,snapshot.bottomPanel,terminalSelected])
  useEffect(()=>{
    if(sshTerminalSelected)setRetainedSshTerminalSession(sessionId)
    else if(snapshot.bottomPanel===undefined)setRetainedSshTerminalSession(undefined)
  },[sessionId,snapshot.bottomPanel,sshTerminalSelected])
  const menuTab=tabMenu===undefined?undefined:tabs.find(tab=>tab.path===tabMenu.path); const menuIndex=menuTab===undefined?-1:tabs.findIndex(tab=>tab.path===menuTab.path); const savedTabs=tabs.filter(tab=>!tab.dirty)
  const selectView=(view:WorkbenchView)=>{if(snapshot.view===view&&primarySideVisible){setPrimarySideVisible(false);return}setPrimarySideVisible(true);service.show(view)}
  const [activityOrder,setActivityOrder]=useState<string[]>(readActivityOrder)
  const [activityHidden,setActivityHidden]=useState<string[]>(()=>{const value=readActivityJSON('dvw:activity-hidden');return Array.isArray(value)?value.filter((id):id is string=>typeof id==='string'&&(ACTIVITY_VIEW_IDS as readonly string[]).includes(id)):[]})
  useEffect(()=>localStorage.setItem('dvw:activity-order-v2',JSON.stringify(activityOrder)),[activityOrder])
  useEffect(()=>localStorage.setItem('dvw:activity-hidden',JSON.stringify(activityHidden)),[activityHidden])
  useEffect(()=>{
    if(activityHidden.includes('chat')&&chatVisible)setChatVisible(false)
    if(activityHidden.includes('terminal')&&snapshot.bottomPanel==='terminal')toggleTerminal(service)
    if(primarySideVisible&&(snapshot.view==='explorer'||snapshot.view==='search'||snapshot.view==='git'||snapshot.view==='ssh')&&activityHidden.includes(snapshot.view))setPrimarySideVisible(false)
  },[activityHidden])
  const openInGroup = useCallback((groupId: string, path: string, line?: number, column?: number, highlight?: string, focusOnReveal = true) => {
    focusGroup(groupId)
    requestAnimationFrame(() => openPath(path, line, column, highlight, focusOnReveal))
  },[focusGroup,openPath])
  useEffect(()=>{
    const current=new Set(reviewSnapshot.changes.map(change=>change.id))
    const previousSeen=new Set(reviewSeenIds.current)
    reviewSeenIds.current=current
    if(!reviewEnabled||!reviewFollowing||!reviewPageVisible||reviewController===undefined){
      if(reviewFollowTimer.current!==undefined){clearTimeout(reviewFollowTimer.current);reviewFollowTimer.current=undefined}
      reviewFollowCandidate.current=undefined
      return
    }
    // Turning follow on after review is already active should still jump to the
    // latest pending change; waiting only for a brand-new ID leaves the user
    // stranded on whichever tab happened to be open.
    const latest=latestReviewFollowChange(reviewSnapshot.changes,previousSeen)
    if(latest===undefined)return
    if(reviewFollowTimer.current!==undefined){clearTimeout(reviewFollowTimer.current);reviewFollowTimer.current=undefined}
    reviewFollowCandidate.current=latest
    const schedule=()=>{
      if(reviewFollowTimer.current!==undefined)clearTimeout(reviewFollowTimer.current)
      const wait=Math.max(0,1500-(Date.now()-reviewInteractionAt.current))
      reviewFollowTimer.current=setTimeout(()=>{reviewFollowTimer.current=undefined;void reviewRunFollowRef.current()},wait)
    }
    reviewRunFollowRef.current=async()=>{
      const candidate=reviewFollowCandidate.current
      if(candidate===undefined||!reviewFollowRef.current||!reviewEnabled||document.visibilityState==='hidden')return
      const snapshot=reviewController.getSnapshot()
      const target=snapshot.changes.find(change=>change.id===candidate.id)??snapshot.changes.find(change=>change.path===candidate.path)
      if(target===undefined)return
      try{
        const inspected=await reviewController.inspect(target.path)
        const targetChange=snapshot.changes.find(change=>change.id===candidate.id)??target
        const change=inspected.changes.find(item=>item.id===targetChange.id)?.id===targetChange.id?targetChange:target
        const location=locateReviewChange(inspected.content,change)
        setReviewActiveId(change.id)
        openPath(change.path,location?.startLine,location===undefined?undefined:1,undefined,false)
      }catch{/* A conflict or vanished file remains visible in its tab and review bar. */}
    }
    schedule()
  },[reviewSnapshot.changes,reviewEnabled,reviewFollowing,reviewPageVisible,reviewController,openPath])
  useEffect(()=>{
    if(!reviewEnabled)return
    const interacted=()=>{
      reviewInteractionAt.current=Date.now()
      if(reviewFollowTimer.current!==undefined){clearTimeout(reviewFollowTimer.current);reviewFollowTimer.current=undefined}
      if(reviewFollowCandidate.current===undefined||!reviewFollowRef.current)return
      reviewFollowTimer.current=setTimeout(()=>{reviewFollowTimer.current=undefined;void reviewRunFollowRef.current()},1500)
    }
    const options:AddEventListenerOptions={passive:true,capture:true}
    window.addEventListener('pointerdown',interacted,options)
    window.addEventListener('wheel',interacted,options)
    window.addEventListener('keydown',interacted,options)
    window.addEventListener('touchstart',interacted,options)
    return()=>{
      window.removeEventListener('pointerdown',interacted,options)
      window.removeEventListener('wheel',interacted,options)
      window.removeEventListener('keydown',interacted,options)
      window.removeEventListener('touchstart',interacted,options)
    }
  },[reviewEnabled])
  const suppressAttachmentDrop=(event:DragEvent)=>{if(!event.dataTransfer.types.includes('Files'))return;const target=event.target;const insideTree=target instanceof Element&&target.closest('.dvw-tree')!==null;if(!insideTree){event.preventDefault();event.stopPropagation()}}
  const commitModelAvailable=commitModels.status==='ready'&&commitModel!==undefined&&commitModels.models.some(model=>model.provider===commitModel.provider&&model.model===commitModel.model)
  const commitModelHint=commitModels.status==='loading'||commitModels.status==='idle'?'正在读取 DSH 聊天中的模型':commitModels.status==='error'||commitModels.unavailable.length>0?'聊天模型当前不可用，请在设置中刷新或重新选择':'没有可用的聊天模型，请在设置中选择'
  const [gitStatusSlot,setGitStatusSlot] = useState<HTMLDivElement|null>(null)
  const settingsPage=<WorkbenchSettings gitChangesView={gitChangesView} setGitChangesView={setGitChangesView} gitDiffStyle={gitDiffStyle} setGitDiffStyle={setGitDiffStyle} gitLineBlame={gitLineBlame} setGitLineBlame={setGitLineBlame} reviewMode={reviewMode} setReviewMode={setReviewMode} reviewFollow={reviewFollow} setReviewFollow={setReviewFollow} theme={theme} setTheme={setTheme} fontSize={fontSize} setFontSize={setFontSize} minimap={minimap} setMinimap={setMinimap} primarySideVisible={primarySideVisible} setPrimarySideVisible={setPrimarySideVisible} chatVisible={sidebarConversationShown||chatVisible} setChatVisible={value=>{setChatVisible(value);if(useConversationSidebar&&sessionId!==undefined){if(value){removeConversationTab();requestConversationSidebar()}else setConversationRequest(undefined)}}} conversationNavigation={conversationNavigation} setConversationNavigation={setConversationNavigation} statusVisible={statusVisible} setStatusVisible={setStatusVisible} markdownView={markdownView} setMarkdownView={setMarkdownView} defaultBrowser={defaultBrowser} setDefaultBrowser={setDefaultBrowser} openMode={openMode} setOpenMode={setOpenMode} resetFloatWindow={resetFloatGeometry} commitDetail={commitDetail} setCommitDetail={setCommitDetail} commitLanguage={commitLanguage} setCommitLanguage={setCommitLanguage} commitModel={commitModel} commitModelConfigured={commitModelConfigured} setCommitModel={selectCommitModel} commitModels={commitModels.models} commitModelStatus={commitModels.status} commitModelUnavailable={commitModels.unavailable} commitModelError={commitModels.error??''} refreshCommitModels={()=>void refreshCommitModels()} chatModel={commitModels.defaultModel} inlineCompletionMode={inlineCompletionMode} setInlineCompletionMode={setInlineCompletionMode} inlineCompletionModel={inlineCompletionModel} setInlineCompletionModel={setInlineCompletionModel} tsIntellisense={tsIntellisense} setTsIntellisense={setTsIntellisense} tsIndex={tsIndex} lspServers={lspServers} lspBusy={lspBusy} lspError={lspError} lspRuntime={lspRuntime} restartLsp={restartLspAction} pythonPath={pythonPath} setPythonPath={changePythonPath} changeLsp={changeLspAction} refreshLsp={refreshLspAction}/>
  if(!snapshot.visible)return settingsNode===undefined?null:createPortal(settingsPage,settingsNode)
  const floatTop=dshTitlebarHeight()
  const floatRectNow=floatMax
    ?{left:0,top:floatTop,width:viewport.width,height:Math.max(320,viewport.height-floatTop)}
    :{left:floatRect.x,top:floatRect.y,width:floatRect.width,height:floatRect.height}
  const floatStyle=floating?{...floatRectNow,paddingTop:FLOAT_BAR_HEIGHT} as CSSProperties:undefined
  const switcher=switcherOpen&&<WorkspaceSwitcher choices={switcherChoices} activeSessionId={sessionId} unavailable={navigation?.available===false} busy={switcherBusy} error={switcherError} theme={colorScheme} onCreate={sessionId===undefined?undefined:()=>void createWorkspace()} onNewSession={newSession} onSetArchived={navigation?.canArchive?async(id,archived)=>{
      setSwitcherError(undefined)
      await navigation.setArchived(id,archived)
      if(archived&&id===sessionId)onArchivedCurrent?.(id)
      setSwitcherChoices(navigation.choices(sessionId))
    }:undefined} onSwitch={switchSession} onOpenWorkspace={enterWorkspace} onClose={()=>setSwitcherOpen(false)}/>
  const undoCurrentArchive=async()=>{
    if(!navigation||!archivedCurrent)return
    setSwitcherBusy(true)
    setSwitcherError(undefined)
    try{
      await navigation.setArchived(archivedCurrent,false)
      onArchivedCurrent?.()
      navigation.openSession(archivedCurrent)
    }catch(error){setSwitcherError(error instanceof Error?error.message:String(error))}
    finally{setSwitcherBusy(false)}
  }
  if(sessionId===undefined)return settingsNode===undefined
    ? <div ref={overlayRef} className="dvw-overlay" data-dvw-theme={colorScheme} data-dvw-theme-name={theme} data-dvw-float={floating||undefined} data-dvw-float-max={floating&&floatMax||undefined} data-dvw-float-fullscreen={floating&&floatFullscreen||undefined} style={floatStyle}>{floating&&<FloatBar fullscreen={floatFullscreen} onPointerDown={event=>beginFloatGesture(event,'move')} onToggleFullscreen={()=>void toggleFloatFullscreen()} onClose={()=>service.hide()}/>}<div className="dvw-empty" style={{gridColumn:'1/4'}}><div>{archivedCurrent?'当前会话已归档。':'请先选择或创建一个 DSH 会话。'}
      {switcherError&&!switcherOpen&&<p role="alert" className="dvw-workspace-error">{switcherError}</p>}
      <div className="dvw-start-tools">
        {archivedCurrent&&<button disabled={switcherBusy} onClick={()=>void undoCurrentArchive()}>撤销归档</button>}
        {navigation?.available&&<button onClick={openSwitcher}>打开工作区</button>}
        <button onClick={()=>service.hide()}>返回 DSH</button>
      </div>{switcher}</div></div></div>
    : createPortal(settingsPage,settingsNode)
  const showingDshPanel=dshTabId!==undefined&&dshTabActive
  const closeDshPanel=()=>{setDshTabActive(false);setDshTabId(undefined);onCloseDshPanel?.()}
  const openFromView=openPath
  const chatShown=chatVisible&&!showingDshPanel&&!chatSuppressedBySidebar&&dockedConversation===undefined
  const conversationEditorShown=dockedConversation?.active===true&&(!showingDshPanel||dockedConversation.group!==focusedId)
  const residentConversationShown=chatShown||conversationEditorShown
  const conversationShown=residentConversationShown||sidebarConversationShown
  // Only change presentation: the user's split tree returns when the native dock closes.
  const conversationOnlyBesideSidebar=nativeSidebar.shown&&dockedConversation!==undefined&&groups.every(group=>group.tabs.length===0)&&dshPanelId===undefined&&snapshot.bottomPanel===undefined
  const displayedLayout=conversationOnlyBesideSidebar?createLeaf(dockedConversation.group):layout
  const floatSurfacePaused=floating&&(settingsOpen||switcherOpen)
  const detachConversation = (showSidebar: boolean) => {
    removeConversationTab()
    setChatVisible(showSidebar)
    leaveDshPanel()
    if(useConversationSidebar&&sessionId!==undefined){
      if(showSidebar){
        conversationFocus.current={sessionId,target:'sidebar'}
        requestConversationSidebar()
      }else{
        conversationFocus.current=undefined
        setConversationRequest(undefined)
      }
    }else if(showSidebar&&chatSuppressedBySidebar)dismissNativeSidebar()
  }
  const returnConversation = () => detachConversation(true)
  const closeConversationBar = () => detachConversation(false)
  const closeEmptyGroup = (groupId: string) => {
    const index = groups.findIndex(group => group.id === groupId)
    if (index < 0 || groups.length === 1 || groups[index]!.tabs.length > 0 || dockedConversation?.group === groupId) return
    const remaining = groups.filter(group => group.id !== groupId)
    setGroups(remaining)
    setLayout(current => removeGroup(current, groupId) ?? createLeaf(remaining[0]!.id))
    if (focusedRef.current === groupId) focusGroup(remaining[Math.max(0, index - 1)]!.id)
  }
  const dockConversation = (groupId: string, index?: number, split?: PaneDropPosition) => {
    if (split !== undefined && paneCount(layout) + dropPaneCount(split) > MAX_PANES) return
    const source = groups.find(group => group.id === dockedConversation?.group)
    // A lone conversation already fills this group; splitting it away would only make an empty pane.
    if (split !== undefined && split.vertical === undefined && source?.id === groupId && source.tabs.length === 0) return
    const target = split === undefined ? groupId : `pane-${crypto.randomUUID()}`
    const empty = `${target}-empty`
    const collapse = source !== undefined && source.id !== target && source.id !== groupId && source.tabs.length === 0
    let next = split === undefined ? groups : [...groups, { id: target, tabs: [] }, ...(split.vertical === undefined ? [] : [{ id: empty, tabs: [] }])]
    if (collapse) next = next.filter(group => group.id !== source.id)
    setGroups(next)
    setLayout(current => {
      const tree = split === undefined ? current : splitForDrop(current, groupId, split, target, empty)
      return collapse ? removeGroup(tree, source.id) ?? createLeaf(target) : tree
    })
    setConversationTab({ sessionId, group: target, index: split === undefined ? index ?? groups.find(group => group.id === target)!.tabs.length : 0, active: true })
    setChatVisible(true)
    leaveDshPanel()
    if(useConversationSidebar){
      if(dockedConversation===undefined)conversationFocus.current={sessionId,target:'editor'}
      setConversationRequest(undefined)
      nativeConversation?.close(sessionId)
    }
    if (chatSuppressedBySidebar) dismissNativeSidebar()
    focusGroup(target)
  }
  conversationActionRef.current=detail=>{
    if(detail?.sessionId!==sessionId)return
    if(detail.action==='open-editor')dockConversation(focusedRef.current)
    else if(detail.action==='return-sidebar')returnConversation()
    else if(detail.action==='close')closeConversationBar()
    else if(detail.action==='close-sidebar'){
      setConversationRequest(undefined)
      nativeConversation?.close(sessionId)
    }
    else if(detail.action==='open-sidebar'){
      openNativeSidebarOnly(nativeSidebarRef.current)
    }
  }
  const renderPaneChrome = (group: EditorGroup, tabs: Tab[], active: string | undefined, activeTab: Tab | undefined, focused: boolean, paneMarkdown: boolean, paneDiffMarkdown: boolean, markdownPreview: boolean) => {
    const conversation = dockedConversation?.group === group.id ? dockedConversation : undefined
    const conversationIndex = conversation === undefined ? -1 : Math.min(conversation.index, tabs.length)
    const conversationButton = conversation === undefined ? null : <button key="conversation" type="button" className="dvw-tab" data-dvw-conversation-tab="" data-active={conversation.active&&(!focused||(!dshTabActive))}
      draggable onDragStart={startConversationDrag} onDragEnd={endConversationDrag} title="DSH 对话（拖动可移动标签或分屏）"
      onClick={()=>{focusGroup(group.id);leaveDshPanel();setConversationTab(current=>current&&{...current,active:true})}}
      onAuxClick={event=>{if(event.button===1){event.preventDefault();closeConversationBar()}}} onMouseDown={event=>{if(event.button===1)event.preventDefault()}}>
      <DshMark/><span className="dvw-tab-name">DSH 对话</span><span className="dvw-tab-close" title="关闭对话栏" onClick={event=>{event.stopPropagation();closeConversationBar()}}><Icon name="close"/></span>
    </button>
    const setActive = (value?: string) => { focusGroup(group.id); setActiveIn(group.id, value) }
    const setTabs = (update: Tab[] | ((rows: Tab[]) => Tab[])) => setTabsIn(group.id, update)
    const close = (tab: Tab) => closeInGroup(group.id, tab)
    const openPath = (path: string, line?: number, column?: number, highlight?: string) => openInGroup(group.id, path, line, column, highlight)
    const markdown = paneMarkdown
    const diffMarkdown = paneDiffMarkdown
    const showTextDiff = activeTab?.diff !== undefined && !(diffMarkdown && activeTab.preview)
    const diffControls = activeTab?.diff&&<>{diffMarkdown&&<div className="dvw-diff-preview-switch"><button className="dvw-mode-button" data-diff-view="diff" data-active={!activeTab.preview} onClick={()=>setTabs(rows=>rows.map(tab=>tab.path===activeTab.path?{...tab,preview:false}:tab))}><Icon name="diff"/> 差异</button><button className="dvw-mode-button" data-diff-view="preview" data-active={activeTab.preview} onClick={()=>setTabs(rows=>rows.map(tab=>tab.path===activeTab.path?{...tab,preview:true}:tab))}><Icon name="preview"/> 预览</button></div>}{!activeTab.preview&&<><button className="dvw-mode-button dvw-diff-mode-button" data-mode="inline" data-active={diffMode==='inline'} title="内联视图" aria-label="内联视图" aria-pressed={diffMode==='inline'} onClick={()=>selectDiffMode('inline')}><Icon name="diff-single"/> 内联</button><button className="dvw-mode-button dvw-diff-mode-button" data-mode="split" data-active={diffMode==='split'} title="并排视图" aria-label="并排视图" aria-pressed={diffMode==='split'} onClick={()=>selectDiffMode('split')}><Icon name="diff-sidebyside"/> 并排</button></>}</>
    const diffVersions = activeTab?.gitTarget?.mode === 'staged' ? ['HEAD', '暂存区'] as const
      : activeTab?.path.startsWith('diff:commit:') ? ['原版本', '对比版本'] as const
      : ['暂存区', '工作区'] as const

    const headings = markdownPreview && activeTab ? markdownHeadings(activeTab.diff?.modified ?? activeTab.draft) : []
    const paneReviewChanges=reviewEnabled&&activeTab!==undefined?(reviewByPath.get(activeTab.path)??[]):[]
    const activeReviewChanges=paneReviewChanges
    const hasActiveReview=activeReviewChanges.length>0
    const gitReviewPath=activeTab?.diffSourcePath!==undefined&&!activeTab.path.startsWith('diff:commit:')?activeTab.diffSourcePath:undefined
    const inlineReviewChanges=activeReviewChanges.filter(change=>!change.created||activeReviewChanges.length===1)
    const rejectReview=(ids:string[])=>{if(activeTab!==undefined)void rejectReviewIn(group.id,activeTab,ids)}
    const selectHeading = (index: number) => { if (activeTab === undefined) return; setTabs(rows => rows.map(tab => tab.path === activeTab.path ? { ...tab, preview: true } : tab)); window.setTimeout(() => window.dispatchEvent(new CustomEvent('dvw-markdown-heading', { detail: index })), 50) }
    return <><div className="dvw-tabs" data-empty={(tabs.length===0&&conversation===undefined&&dshPanelId===undefined)||undefined}><div className="dvw-tab-list" ref={focused?tabListRef:undefined}>{focused&&dshPanelId!==undefined&&<button className="dvw-tab" data-active={dshTabActive} data-dvw-dsh-tab="" title={`${dshPanelLabel(dshPanelId)}（DSH 官方页面）`} onClick={()=>setDshTabActive(true)}><span className="dvw-dsh-tab-mark"/><span className="dvw-tab-name">{dshPanelLabel(dshPanelId)}</span><span className="dvw-tab-close" onClick={event=>{event.stopPropagation();closeDshPanel()}}><Icon name="close"/></span></button>}{tabs.flatMap((tab,index)=>{const count=reviewEnabled?(reviewByPath.get(tab.path)?.length??0):0;const conflict=reviewEnabled&&(reviewByPath.get(tab.path)??[]).some(change=>reviewSnapshot.conflicts[change.id]!==undefined);return [index===conversationIndex?conversationButton:null,<button className="dvw-tab" data-active={tab.path===active&&!dshTabActive} data-review-conflict={conflict||undefined} key={tab.path} data-tab-path={tab.path} draggable onDragStart={event=>startTabDrag(event,group.id,tab)} onDragEnd={endTabDrag} title={conflict?`${tab.diffSourcePath??tab.path} · AI 改动与当前文件状态冲突`:tab.diffSourcePath??tab.path} onClick={()=>{setDshTabActive(false);setActive(tab.path)}} onAuxClick={event=>{if(event.button===1){event.preventDefault();close(tab)}}} onMouseDown={event=>{if(event.button===1)event.preventDefault()}} onContextMenu={event=>{event.preventDefault();setDshTabActive(false);setActive(tab.path);setTabMenu({x:event.clientX,y:event.clientY,path:tab.path})}}><FileIcon name={tabLabel(tab)} className="dvw-tab-icon"/><span className="dvw-tab-name">{tab.dirty?'● ':''}{tabLabel(tab)}</span>{count>0&&<span className="dvw-tab-review" data-conflict={conflict||undefined} title={`${count} 处 AI 改动待审阅`}>{count}</span>}<span className="dvw-tab-close" onClick={event=>{event.stopPropagation();close(tab)}}><Icon name="close"/></span></button>]})}{conversationIndex===tabs.length&&conversationButton}</div></div><div className="dvw-editor" data-dvw-focused-editor={focused||undefined} data-review={hasActiveReview||undefined} data-outline={markdownPreview&&outlineVisible&&headings.length>0} onKeyDownCapture={event=>{if(!hasActiveReview||activeTab===undefined||!(event.target instanceof Element)||event.target.closest('.monaco-editor')===null)return;const command=event.ctrlKey||event.metaKey;if(command&&!event.altKey&&!event.shiftKey&&event.key==='Enter'){event.preventDefault();event.stopPropagation();keepReview(activeReviewChanges.map(change=>change.id));return}if(command&&!event.altKey&&!event.shiftKey&&event.key==='Backspace'){event.preventDefault();event.stopPropagation();rejectReview(activeReviewChanges.map(change=>change.id));return}const singleModifier=navigator.userAgent.includes('Mac')?event.ctrlKey&&!event.metaKey&&!event.altKey:event.altKey&&!command;if(singleModifier&&!event.shiftKey&&(event.code==='KeyY'||event.code==='KeyN')){const change=inlineReviewChanges.find(item=>item.id===reviewActiveId)??inlineReviewChanges[0];if(change===undefined)return;event.preventDefault();event.stopPropagation();if(event.code==='KeyY')keepReview([change.id]);else rejectReview([change.id])}}}>{error&&<div className="dvw-error"><button className="dvw-icon" onClick={()=>setError(undefined)}><Icon name="close"/></button>{error}</div>}{markdownPreview&&outlineVisible&&headings.length>0&&<MarkdownOutline headings={headings} onClose={()=>setOutlineVisible(false)} onHeading={selectHeading}/>} {markdown&&activeTab&&<div className="dvw-editor-toolbar"><button className="dvw-icon dvw-outline-toggle" data-active={outlineVisible} title={outlineVisible?'关闭 Markdown 大纲':'显示 Markdown 大纲'} onClick={()=>setOutlineVisible(value=>!value)}><Icon name="list-tree"/></button><button className="dvw-mode-button" data-active={!activeTab.preview} onClick={()=>setTabs(rows=>rows.map(tab=>tab.path===activeTab.path?{...tab,preview:false}:tab))}><Icon name="code"/> 源码</button><button className="dvw-mode-button" data-active={activeTab.preview} onClick={()=>setTabs(rows=>rows.map(tab=>tab.path===activeTab.path?{...tab,preview:true}:tab))}><Icon name="preview"/> 预览</button></div>}{activeTab?.diff&&!showTextDiff&&<div className="dvw-editor-toolbar dvw-diff-toolbar">{diffControls}</div>}<div className="dvw-editor-body" data-toolbar={markdown||activeTab?.diff!==undefined} style={{top:(markdown&&!activeTab?.preview?35:0)+(activeTab?.diff&&!showTextDiff?35:0)}}>{conversation?.active?<div data-dvw-conversation-editor=""/>:activeTab===undefined?<div className="dvw-empty"><div><strong>DSH Workbench</strong><br/>从资源管理器或搜索结果打开文件<div className="dvw-start-tools"><button onClick={()=>{if(snapshot.bottomPanel!=='terminal')service.toggleBottomPanel('terminal');queueMicrotask(()=>service.runCommand('terminal.new'))}} disabled={!terminalAvailable}><Icon name="terminal"/>新建终端</button><button onClick={openSwitcher}><Icon name="folder-opened"/>打开工作区</button>{groups.length>1&&group.tabs.length===0&&conversation===undefined&&<button title="关闭当前空白编辑组" onClick={()=>closeEmptyGroup(group.id)}><Icon name="close"/>关闭</button>}</div></div></div>:activeTab.diff?diffMarkdown&&activeTab.preview?<MarkdownPreview source={activeTab.diff.modified} sessionId={sessionId} path={activeTab.diffSourcePath??''}/>:<GitFileDiff key={activeTab.path} uri={`${workspace?.cwd??''}/${activeTab.path}`} diff={activeTab.diff}
      applyHunk={activeTab.gitTarget && !isRemoteFileUri(activeTab.gitTarget.path) && activeTab.diff.staging?.mode === activeTab.gitTarget.mode
        ? index => applyGitHunk(activeTab, index) : undefined}
      mode={diffMode} style={gitDiffStyle} viewControls={diffControls} versions={diffVersions} sourcePath={activeTab.diffSourcePath} blameSessionId={gitLineBlame?sessionId:undefined} reviewActions={gitReviewPath===undefined?undefined:{onAsk:range=>askFileToDsh(gitReviewPath,range)}} theme={colorScheme} fontSize={fontSize}/>:activeTab.imageUrl?<ImagePreview key={activeTab.path} src={activeTab.imageUrl} path={activeTab.diffSourcePath??activeTab.path} view={previewView(group.id,activeTab.path)}/>:activeTab.documentPreview&&activeTab.documentUrl?<DocumentPreview key={activeTab.path} kind={activeTab.documentPreview} src={activeTab.documentUrl} path={activeTab.diffSourcePath??activeTab.path} view={previewView(group.id,activeTab.path)}/>:activeTab.loaded===false?<div className="dvw-message">{activeTab.loadError===undefined?'正在加载文件…':<>{activeTab.loadError} <button type="button" onClick={()=>{setTabsIn(group.id,rows=>rows.map(row=>row.path===activeTab.path?{...row,loadError:undefined}:row));loadTab(activeTab.path,group.id)}}>重试读取文件</button></>}</div>:markdown&&activeTab.preview?<MarkdownPreview source={activeTab.draft} sessionId={sessionId} path={activeTab.path}/>:activeTab.binary||activeTab.tooLarge?<div className="dvw-message">{activeTab.binary?'二进制文件无法在文本编辑器或差异视图中打开':`文件超过 5 MiB：${activeTab.path}`}{activeTab.binary&&activeTab.diffSourcePath!==undefined&&!activeTab.path.startsWith('diff:commit:')&&<button onClick={()=>void openPath(activeTab.diffSourcePath!)}>打开文件</button>}</div>:<MonacoEditor viewScope={group.id} uri={activeTab.referenceUri??editorModelUri(workspace?.cwd??'',activeTab.path)} readOnly={activeTab.referenceUri!==undefined} aiCompletion={focused&&!showingDshPanel&&!switcherOpen&&!isRemoteFileUri(activeTab.path)?inlineCompletion:undefined} onCompletionError={setError} breakpoints={(debugState.breakpoints[activeTab.path]??[]).map(row=>row.line)} pausedLine={debugState.frames.find(frame=>{if(frame.path===undefined)return false;const norm=(v:string)=>v.replace(/\\/g,'/');return norm(frame.path).endsWith(norm(activeTab.path))})?.line} onToggleBreakpoint={line=>{if(sessionId!==undefined&&activeTab.referenceUri===undefined&&!isRemoteFileUri(activeTab.path))debugController.toggleBreakpoint(sessionId,activeTab.path,line)}} onAddToDsh={activeTab.referenceUri===undefined?selection=>addReferenceToDsh(activeTab.path,{selection}):undefined} value={activeTab.draft} theme={colorScheme} fontSize={fontSize} minimap={minimap} line={activeTab.line} endLine={activeTab.endLine} column={activeTab.column} highlight={activeTab.highlight} focusOnReveal={activeTab.focusOnReveal} blame={gitLineBlame&&sessionId&&activeTab.referenceUri===undefined&&!isRemoteFileUri(activeTab.path)?{sessionId,path:activeTab.path,revision:activeTab.revision,dirty:activeTab.dirty}:undefined} review={reviewEnabled&&inlineReviewChanges.length>0?{changes:inlineReviewChanges.map(change=>({...change,...(reviewSnapshot.conflicts[change.id]===undefined?{}:{conflict:reviewSnapshot.conflicts[change.id]})})),activeId:reviewActiveId,busy:reviewSnapshot.busy||reviewSnapshot.working,rejectDisabled:reviewSnapshot.busy||reviewSnapshot.working||activeTab.dirty,onFocus:setReviewActiveId,onKeep:changeId=>keepReview([changeId]),onReject:changeId=>rejectReview([changeId]),onAsk:change=>askFileToDsh(activeTab.path,locateReviewChange(activeTab.draft,change))}:undefined} onChange={draft=>updateDraft(activeTab.path,draft)} onSave={()=>void save(activeTab)}/>}</div></div></>
  }

  // ---- editor groups -------------------------------------------------------
  const paneUnderPointer = (event: DragEvent | globalThis.DragEvent) => paneAtPoint([...document.querySelectorAll<HTMLElement>('.dvw-pane')], event.clientX, event.clientY) ?? null
  const paneDragOver = (event: DragEvent) => {
    const conversation = isConversationDrag(event)
    if (!conversation && draggedTab === undefined && draggedEntry === undefined) return
    // The drop target is usually an open editor, and Monaco handles drag-and-drop itself: claim the
    // gesture here so its dragover/drop never sees it, and the pane logic below still runs.
    event.stopPropagation()
    // A drop is only delivered when dragover cancelled the default; do it before any early return,
    // or a valid-looking preview ends with a browser-refused drop.
    event.preventDefault()
    if (conversation || draggedTab !== undefined) {
      const pane = paneUnderPointer(event)
      if (pane === null || pane === undefined) return
      event.preventDefault(); event.dataTransfer.dropEffect = 'move'
      const group = pane.dataset.group ?? ''
      const rect = pane.getBoundingClientRect()
      const hit = (event.target as HTMLElement).closest('.dvw-tabs') !== null ? undefined : dropPosition(rect, event.clientX - rect.left, event.clientY - rect.top)
      if (hit !== undefined) {
        if (paneCount(layout) + dropPaneCount(hit) > MAX_PANES) { event.dataTransfer.dropEffect = 'none'; setPaneDrop(undefined); setTabDrop(undefined); return }
        setTabDrop(undefined)
        if (paneDrop?.group !== group || paneDrop.direction !== hit.direction || paneDrop.position !== hit.position || paneDrop.vertical !== hit.vertical) setPaneDrop({ group, ...hit })
        return
      }
      // Inside the body: insert into this group at the position the pointer implies.
      setPaneDrop(undefined)
      const marks = [...pane.querySelectorAll<HTMLElement>('[data-tab-path]')]
      const index = marks.filter(mark => { const box = mark.getBoundingClientRect(); return event.clientX > box.left + box.width / 2 }).length
      if (tabDrop?.group !== group || tabDrop.index !== index) setTabDrop({ group, index })
      return
    }
    if (draggedEntry === undefined) return
    // A folder carries no editor content of its own: show the not-allowed cursor instead of ignoring the drag.
    if (draggedEntry.kind !== "file") { if (event.target instanceof HTMLElement && event.target.closest(".dvw-pane") !== null) event.dataTransfer.dropEffect = "none"; return }
    const pane = paneUnderPointer(event)
    if (pane === null || pane === undefined) return
    event.preventDefault(); event.dataTransfer.dropEffect = 'copy'
    const rect = pane.getBoundingClientRect()
    const hit = dropPosition(rect, event.clientX - rect.left, event.clientY - rect.top)
    // At the cap only a split is refused; opening in the pane itself stays available.
    if (hit !== undefined && paneCount(layout) + dropPaneCount(hit) > MAX_PANES) {
      event.dataTransfer.dropEffect = 'none'
      if (paneDrop !== undefined) setPaneDrop(undefined)
      return
    }
    const group = pane.dataset.group ?? ''
    if (hit === undefined) { if (paneDrop !== undefined) setPaneDrop(undefined); return }
    if (paneDrop?.group !== group || paneDrop.direction !== hit.direction || paneDrop.position !== hit.position || paneDrop.vertical !== hit.vertical) setPaneDrop({ group, ...hit })
  }
  const paneDragLeave = (event: DragEvent) => {
    const host = (event.currentTarget as HTMLElement | null)
    const next = event.relatedTarget as Node | null
    if (host !== null && next !== null && host.contains(next)) return
    if (next === null) return
    setPaneDrop(undefined); setTabDrop(undefined)
  }
  const splitGroup = (groupId: string, split: PaneDropPosition, path: string) => {
    setPaneDrop(undefined)
    if (paneCount(layout) + dropPaneCount(split) > MAX_PANES) return
    const added = `pane-${crypto.randomUUID()}`
    const empty = `${added}-empty`
    setGroups(current => [...current, { id: added, tabs: [] }, ...(split.vertical === undefined ? [] : [{ id: empty, tabs: [] }])])
    setLayout(current => splitForDrop(current, groupId, split, added, empty))
    openInGroup(added, path)
  }
  const moveTabInto = (from: string, path: string, to: string, index: number | undefined, split?: PaneDropPosition) => {
    const source = groups.find(row => row.id === from)
    const tab = source?.tabs.find(row => row.path === path)
    if (source === undefined || tab === undefined) return
    if (split === undefined) {
      const moved = moveTabToGroup(groups, from, path, to, index)
      if (moved === undefined) {
        // Nothing to reorder, or the file is already open there: hand the user that pane instead.
        if (to !== from) { focusGroup(to); setActiveIn(to, path) }
        return
      }
      const emptied = dockedConversation?.group !== from && moved.some(row => row.id === from && row.tabs.length === 0)
      const next = emptied && moved.length > 1 ? moved.filter(row => row.id !== from) : moved
      if (emptied && moved.length > 1) setLayout(current => removeGroup(current, from) ?? createLeaf(next[0]!.id))
      setGroups(next)
      if (dockedConversation?.group === from && next.some(group => group.id === from && group.tabs.length === 0)) setConversationTab(current => current && { ...current, active: true })
      deactivateConversationIn(to)
      focusGroup(to)
      return
    }
    if (paneCount(layout) + dropPaneCount(split) > MAX_PANES) return
    const targetId = `pane-${crypto.randomUUID()}`
    const empty = `${targetId}-empty`
    const rest = source.tabs.filter(row => row.path !== path)
    const collapses = rest.length === 0 && dockedConversation?.group !== from && from !== to
    let next: EditorGroup[] = groups.map(row => row.id !== from ? row : { ...row, tabs: rest, active: row.active === path ? rest.at(-1)?.path : row.active })
    next = [...next, { id: targetId, tabs: [tab], active: path }, ...(split.vertical === undefined ? [] : [{ id: empty, tabs: [] }])]
    if (collapses) next = next.filter(row => row.id !== from)
    setLayout(current => {
      const tree = splitForDrop(current, to, split, targetId, empty)
      return collapses ? (removeGroup(tree, from) ?? createLeaf(targetId)) : tree
    })
    setGroups(next)
    if (dockedConversation?.group === from && rest.length === 0) setConversationTab(current => current && { ...current, active: true })
    focusGroup(targetId)
  }
  // Two panes, two files: dropping one on the other trades places, which is what comparing them
  // looks like. A target with no file, or one already showing this file, falls through to a move.
  const swapTabs = (from: string, path: string, to: string) => {
    if (dockedConversation?.group === to && dockedConversation.active) { moveTabInto(from, path, to, undefined); return }
    const next = swapActiveTab(groups, from, path, to)
    if (next === undefined) { moveTabInto(from, path, to, undefined); return }
    setGroups(next)
    deactivateConversationIn(to)
    focusGroup(to)
  }

  // Where the pointer is now, not where the preview last rendered. A quick release can arrive
  // before the final dragover commits, and reading that state dropped the file one zone away.
  const dropTargetAt = (event: DragEvent) => {
    const pane = paneUnderPointer(event)
    const rect = pane?.getBoundingClientRect()
    const target = event.target
    const inTabs = target instanceof Element && target.closest('.dvw-tabs') !== null
    const hit = rect === undefined || inTabs ? undefined : dropPosition(rect, event.clientX - rect.left, event.clientY - rect.top)
    let index: number | undefined
    if (hit === undefined && pane !== null) {
      const marks = [...pane.querySelectorAll<HTMLElement>('[data-tab-path]')]
      index = marks.filter(mark => { const box = mark.getBoundingClientRect(); return event.clientX > box.left + box.width / 2 }).length
    }
    return { pane, hit, index }
  }

  const paneDropHandler = (event: DragEvent) => {
    const conversation = isConversationDrag(event)
    if (!conversation && draggedTab === undefined && draggedEntry === undefined) return
    event.stopPropagation()
    event.preventDefault()
    if (conversation) {
      const { pane, hit, index } = dropTargetAt(event)
      endConversationDrag()
      setPaneDrop(undefined); setTabDrop(undefined)
      if (pane?.dataset.group !== undefined) dockConversation(pane.dataset.group, index, hit)
      return
    }
    if (draggedTab !== undefined) {
      const tab = draggedTab
      endTabDrag()
      const { pane, hit, index } = dropTargetAt(event)
      const groupId = pane?.dataset.group ?? tab.group
      setPaneDrop(undefined); setTabDrop(undefined)
      if (hit !== undefined) moveTabInto(tab.group, tab.path, groupId, undefined, hit)
      else if (groupId !== tab.group && (event.target as HTMLElement).closest('.dvw-tabs') === null) swapTabs(tab.group, tab.path, groupId)
      else moveTabInto(tab.group, tab.path, groupId, index)
      return
    }
    const entry = draggedEntry
    if (entry?.kind !== 'file') return
    endEntryDrag()
    const { pane, hit } = dropTargetAt(event)
    const groupId = pane?.dataset.group ?? focusedRef.current
    setPaneDrop(undefined); setTabDrop(undefined)
    if (hit !== undefined) splitGroup(groupId, hit, entry.path)
    else openInGroup(groupId, entry.path)
  }
  // Handle pane hits at document capture even when the target is Monaco inside
  // the workbench: host capture handlers can cancel propagation before React.
  // preventDefault alone means "allow drop", not that our internal drag is done.
  dragCaptureRef.current = { over: paneDragOver, drop: paneDropHandler }

  const closeInGroup = (groupId: string, tab: Tab) => {
    const group = groups.find(row => row.id === groupId)
    if (group === undefined) return
    if (tab.dirty && !confirm(`${tab.path} 有未保存更改，确定关闭？`)) return
    loadingTabs.current.delete(tabLoadKey(groupId,tab.path))
    const rest = group.tabs.filter(row => row.path !== tab.path)
    if (rest.length === 0 && groups.length > 1 && dockedConversation?.group !== groupId) {
      const remaining = groups.filter(row => row.id !== groupId)
      setGroups(remaining)
      setLayout(current => removeGroup(current, groupId) ?? createLeaf(remaining[0]!.id))
      if (focusedRef.current === groupId) focusGroup(remaining[0]!.id)
      return
    }
    setGroups(current => current.map(row => row.id !== groupId ? row : { ...row, tabs: rest, active: row.active === tab.path ? rest.at(-1)?.path : row.active }))
    if (rest.length === 0 && dockedConversation?.group === groupId) setConversationTab(current => current && { ...current, active: true })
  }
  const dragSplitter = (event: ReactPointerEvent<HTMLElement>, id: string, direction: SplitDirection) => {
    if (event.button !== 0) return
    event.preventDefault()
    const parent = (event.currentTarget as HTMLElement).parentElement
    if (parent === null) return
    const rect = parent.getBoundingClientRect()
    const move = (moveEvent: PointerEvent) => {
      const ratio = direction === 'row'
        ? (moveEvent.clientX - rect.left) / rect.width
        : (moveEvent.clientY - rect.top) / rect.height
      setLayout(current => setRatio(current, id, ratio))
    }
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
  }
  const renderNode = (node: PaneNode): ReactNode => {
    if (node.kind === 'leaf') return groups.some(group => group.id === node.group) ? renderPane(node.group) : null
    const splitter = <div className="dvw-splitter" data-direction={node.direction} onPointerDown={event => dragSplitter(event, node.id, node.direction)}/>
    return (
      <div className="dvw-split" data-direction={node.direction} key={node.id}>
        <div className="dvw-slot" style={{ flexGrow: node.ratio }}>{renderNode(node.first)}</div>
        {splitter}
        <div className="dvw-slot" style={{ flexGrow: 1 - node.ratio }}>{renderNode(node.second)}</div>
      </div>
    )
  }
  const renderPane = (groupId: string) => {
    const group = groups.find(row => row.id === groupId) ?? { id: groupId, tabs: [] }
    const paneActive = dockedConversation?.group === groupId && dockedConversation.active ? undefined : group.active
    const paneTab = group.tabs.find(row => row.path === paneActive)
    const focused = groupId === focusedId
    const drop = paneDrop !== undefined && paneDrop.group === groupId ? paneDrop : undefined
    const paneMarkdown = paneTab !== undefined && !paneTab.path.startsWith('diff:') && /\.md$/i.test(paneTab.path)
    const paneDiffMarkdown = paneTab?.diff !== undefined && /\.md$/i.test(paneTab.diffSourcePath ?? '')
    const panePreview = paneMarkdown || (paneDiffMarkdown && paneTab?.preview === true)
    return (
      <section className="dvw-pane" key={groupId} data-group={groupId} data-focused={focused || undefined} data-drop={drop === undefined ? undefined : `${drop.direction}-${drop.position}${drop.vertical === undefined ? '' : `-${drop.vertical}`}`} data-tab-target={tabDrop?.group === groupId || undefined} onClickCapture={() => { if (focusedRef.current !== groupId) focusGroup(groupId) }}>
        {drop !== undefined && <PaneDropPreview {...drop}/>}
        {renderPaneChrome(group, group.tabs, paneActive, paneTab, focused, paneMarkdown, paneDiffMarkdown, panePreview)}
      </section>
    )
  }
  return <div ref={overlayRef} className="dvw-overlay" data-dvw-theme={colorScheme} data-dvw-theme-name={theme} data-dvw-chat={chatShown||undefined} data-dvw-conversation={conversationShown&&!floatSurfacePaused} data-dvw-editor-empty={chatShown&&!editorHasContent||undefined} data-dvw-primary-side={primarySideVisible||undefined} data-dvw-status={statusVisible||undefined} data-dvw-bottom-panel={snapshot.bottomPanel||undefined} data-dvw-float={floating||undefined} data-dvw-float-max={floating&&floatMax||undefined} data-dvw-float-fullscreen={floating&&floatFullscreen||undefined} style={{...(floatStyle??{}),'--dvw-side-width':`${nativeLayout.sideWidth}px`,'--dvw-chat-width':`${nativeLayout.chatWidth}px`} as CSSProperties} role="dialog" aria-label="VS Code 工作台" onDragEnterCapture={suppressAttachmentDrop} onDragOverCapture={suppressAttachmentDrop} onDropCapture={suppressAttachmentDrop}>
    {floating&&<>
      {!floatMax&&!floatFullscreen&&FLOAT_HANDLES.map(mode=><div key={mode} className="dvw-float-handle" data-handle={mode} onPointerDown={event=>beginFloatGesture(event,mode)}/>)}
      <FloatBar name={workspace?.name} fullscreen={floatFullscreen} onPointerDown={event=>beginFloatGesture(event,'move')} onToggleFullscreen={()=>void toggleFloatFullscreen()} onClose={()=>service.hide()}/>
    </>}
    <WorkbenchTitlebar name={workspace?.name}/>
    <DshConversationMenu menus={conversationMenus} sessionId={sessionId} editor={dockedConversation!==undefined} onOpen={()=>dockConversation(focusedId)} onReturn={returnConversation} onClose={closeConversationBar} onOpenSidebar={rightSidebar===undefined?undefined:()=>openNativeSidebarOnly(nativeSidebarRef.current)}/>
    {dshTabId!==undefined&&<DshPanelPage panelId={dshTabId} active={showingDshPanel&&!floatSurfacePaused} floating={floating}/>}
    <DshConversationPanel editor={conversationEditorShown} visible={residentConversationShown&&!floatSurfacePaused} width={nativeLayout.chatWidth} statusHeight={statusVisible?30:6} floating={floating} onRootChange={setConversationRoot}/>
    <DshConversationTheme visible={residentConversationShown} colorScheme={colorScheme} followDsh={false}/>
    {sessionId !== undefined && <SshChatTarget key={sessionId} conversationRoot={activeConversationRoot??null} sessionId={sessionId} visible={conversationShown && !floatSurfacePaused} status={sshChatStatus} localName={workspace?.name}
      onSelect={selectSshChat} onOpenSsh={() => { setPrimarySideVisible(true); service.show('ssh') }}/>}
    <DshReviewActions conversationRoot={activeConversationRoot} visible={conversationShown&&reviewEnabled} files={reviewFiles} count={reviewSnapshot.changes.length} disabled={reviewSnapshot.busy||reviewSnapshot.working} onOpen={path=>void openPath(path)} onAcceptAll={keepAllReview} onRejectAll={()=>void rejectAllReview()}/>
    {chatShown&&<aside className="dvw-chat"><PanelResizer className="dvw-chat-resizer" label="拖动调整 DSH 对话栏宽度" size={nativeLayout.chatWidth} min={Math.min(DSH_CHAT_MIN_WIDTH,chatWidthLimit)} max={chatWidthLimit} defaultSize={DSH_CHAT_DEFAULT_WIDTH} direction={-1} hideBelow={200} onHide={()=>setChatVisible(false)} onResize={resizeChat}/>{!floating&&<header className="dvw-chat-head"><span><DshMark/> DSH</span><button className="dvw-icon" title="关闭 DSH 对话栏" onClick={()=>setChatVisible(false)}><Icon name="close"/></button></header>}<div className="dvw-chat-body"/></aside>}
    {switcher}
    {settingsNode!==undefined&&createPortal(settingsPage,settingsNode)}
    {unsupportedTab!==undefined&&sessionId!==undefined&&<CenteredOpenWith key={unsupportedTab.path} sessionId={sessionId} path={unsupportedTab.path} label={unsupportedTab.label}/>}
    <ActivityBar
        views={[
          {id:'explorer',label:'资源管理器',icon:<Icon name="files"/>,active:primarySideVisible&&snapshot.view==='explorer',onActivate:()=>selectView('explorer')},
          {id:'search',label:'搜索',icon:<Icon name="search"/>,active:primarySideVisible&&snapshot.view==='search',onActivate:()=>selectView('search')},
          {id:'git',label:'源代码管理',icon:<Icon name="source-control"/>,active:primarySideVisible&&snapshot.view==='git',onActivate:()=>selectView('git')},
          {id:'ssh',label:'SSH 远程开发',icon:<Icon name="remote-explorer"/>,active:primarySideVisible&&snapshot.view==='ssh',onActivate:()=>selectView('ssh')},
          {id:'debug',label:snapshot.bottomPanel==='debug'?'隐藏调试面板（F5 启动调试）':'调试：断点 / 调用栈 / 变量（F5 启动）',icon:<Icon name="debug-alt"/>,active:snapshot.bottomPanel==='debug',onActivate:()=>service.toggleBottomPanel('debug')},
          {id:'terminal',label:terminalAvailable?(snapshot.bottomPanel==='terminal'?'隐藏终端':'显示终端'):'终端适配器未安装',icon:<Icon name="terminal"/>,active:snapshot.bottomPanel==='terminal',disabled:!terminalAvailable,onActivate:()=>toggleTerminal(service)},
          {id:'chat',label:showingDshPanel?'返回 DSH 对话 (Ctrl+Alt+B)':dockedConversation!==undefined?'显示 DSH 对话标签 (Ctrl+Alt+B)':conversationShown?'关闭 DSH 对话栏 (Ctrl+Alt+B)':'显示 DSH 对话栏 (Ctrl+Alt+B)',icon:<DshMark size={22}/>,active:conversationShown,onActivate:toggleConversation},
        ]}
        fixed={[
          {id:'workspaces',label:'打开工作区 / 切换会话',icon:<Icon name="folder-opened"/>,active:false,onActivate:openSwitcher},
          ...(rightSidebar===undefined?[]:[{id:'native-sidebar',label:'DSH 原生右侧栏',icon:<Icon name={nativeSidebar.shown?'layout-sidebar-right':'layout-sidebar-right-off'}/>,active:nativeSidebar.shown,expanded:nativeSidebar.shown,disabled:!nativeSidebar.ready,onActivate:nativeSidebar.toggle}]),
        ]}
        bottom={[
          {id:'home',label:'返回 DSH',icon:<Icon name="home"/>,active:false,onActivate:()=>service.hide()},
          {id:'settings',label:'打开 DSH 设置',icon:<Icon name="settings"/>,active:settingsOpen,onActivate:()=>openSettings?.()},
        ]}
        order={activityOrder} hidden={activityHidden}
        onOrderChange={setActivityOrder} onHiddenChange={setActivityHidden}/>
    <aside className="dvw-side" data-side-width={sideWidth}>{snapshot.view==='explorer'&&workspace!==undefined&&<><ExplorerView onRename={renameWorkspaceEntry} sessionId={sessionId} cwd={workspace.cwd} selected={active} onOpen={openFromView} onOpenSource={openSourceFromView} onAddToDsh={addEntriesToDsh}/>{outlinePath!==undefined&&<section className="dvw-outline dvw-symbol-outline">
      <button className="dvw-outline-head" type="button" aria-expanded={codeOutlineOpen} onClick={()=>setCodeOutlineOpen(value=>!value)}>
        <Icon name={codeOutlineOpen?'chevron-down':'chevron-right'}/> 大纲
      </button>
      {codeOutlineOpen&&<div className="dvw-outline-list">
        <CodeOutline symbols={codeOutline?.path===outlinePath?codeOutline.symbols:[]}
          onSelect={symbol=>openPath(outlinePath,symbol.selectionRange.startLineNumber,symbol.selectionRange.startColumn)}/>
      </div>}
    </section>}</>} {workspace && <SearchView key={JSON.stringify([sessionId, workspace.cwd])} sessionId={sessionId} cwd={workspace.cwd} visible={snapshot.view==='search' && primarySideVisible} focus={searchFocus} isDirty={hasUnsavedSearchFile} onChanged={refreshChangedTabs} onOpen={openFromView}/>} {sessionId!==undefined&&<SSHView onRename={renameWorkspaceEntry} key={`ssh:${sessionId}`} sessionId={sessionId} chatConnectionId={sshChatStatus?.target?.id} visible={snapshot.view==='ssh'&&primarySideVisible} isDirty={hasUnsavedSearchFile} onOpen={openFromView} onOpenSource={openSourceFromView}
      onAddToDsh={(connection, entry) => addReferenceToDsh(remoteFileUri(connection.id, entry.path), { directory: entry.kind === 'directory' })}
      onDiff={(path,diff,title,source,mode)=>openDiff(path,diff,title,source,undefined,{path:source,mode})} onChanged={refreshChangedTabs} onTerminal={(connection,options)=>{requestSshTerminal(connection);if(options?.open!==false&&snapshot.bottomPanel!=='ssh-terminal')service.toggleBottomPanel('ssh-terminal')}}/>} {(snapshot.view==='git'||(workspace&&statusVisible))&&<GitView visible={snapshot.view==='git'} statusSlot={statusVisible?gitStatusSlot:null} sessionId={sessionId} cwd={workspace?.cwd ?? cwd} preferences={commitPreferences} changesView={gitChangesView} setChangesView={setGitChangesView} model={commitModel} key={JSON.stringify(['git', sessionId, workspace?.cwd ?? cwd])} onOpenFile={openFromView} modelConfigured={commitModelConfigured} modelAvailable={commitModelAvailable} modelHint={commitModelHint} onDiff={openDiff}/>}</aside>
    {nativeLayout.sideWidth>0&&<PanelResizer className="dvw-side-resizer" label="拖动调整侧边栏宽度" size={nativeLayout.sideWidth} min={Math.min(PRIMARY_SIDE_MIN_WIDTH,sideWidthLimit)} max={sideWidthLimit} defaultSize={Math.min(210,sideWidthLimit)} direction={1} hideBelow={Math.min(105,Math.floor(nativeLayout.sideWidth))} onHide={()=>setPrimarySideVisible(false)} onResize={resizeSide}/>}
    <main className="dvw-main" onDragOverCapture={paneDragOver} onDragLeaveCapture={paneDragLeave} onDropCapture={paneDropHandler}><div className="dvw-panes">{renderNode(displayedLayout)}</div>{snapshot.bottomPanel===undefined&&<div className="dvw-bottom-reveal" title="向上拖动打开终端" onPointerDown={event=>{if(event.button!==0)return;event.preventDefault();service.toggleBottomPanel('terminal');const statusHeight=statusVisible?24:0;const heightAt=(clientY:number)=>Math.max(120,Math.min(window.innerHeight-160,window.innerHeight-clientY-statusHeight));const move=(e:PointerEvent)=>setPanelHeight(heightAt(e.clientY));const up=()=>{window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up)};window.addEventListener('pointermove',move);window.addEventListener('pointerup',up)}}/>}</main>
    {tabMenu&&menuTab&&<div className="dvw-context-menu dvw-tab-menu" role="menu" style={{left:Math.min(tabMenu.x,window.innerWidth-240),top:Math.min(tabMenu.y,window.innerHeight-180)}} onPointerDown={event=>event.stopPropagation()}>
      <button role="menuitem" onClick={()=>{setTabMenu(undefined);close(menuTab)}}>关闭<span>Ctrl+F4</span></button>
      <button role="menuitem" disabled={tabs.length<=1} onClick={()=>removeTabs(tabs.filter(row=>row.path!==menuTab.path),'关闭其他标签页')}>关闭其他</button>
      <button role="menuitem" disabled={menuIndex<0||menuIndex>=tabs.length-1} onClick={()=>removeTabs(tabs.slice(menuIndex+1),'关闭右侧标签页')}>关闭右侧标签页</button>
      <button role="menuitem" disabled={savedTabs.length===0} onClick={()=>removeTabs(savedTabs,'关闭已保存标签页')}>关闭已保存<span>Ctrl+K U</span></button>
      <button role="menuitem" onClick={closeAll}>全部关闭<span>Ctrl+K W</span></button>
    </div>}
    {snapshot.bottomPanel&&<section className="dvw-bottom" style={{height:panelHeight}}><div className="dvw-bottom-resizer" onPointerDown={event=>{if(event.button!==0)return;event.preventDefault();const startY=event.clientY,startHeight=panelHeight;const move=(e:PointerEvent)=>setPanelHeight(Math.max(120,Math.min(window.innerHeight-160,startHeight+startY-e.clientY)));const up=(e:PointerEvent)=>{window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);if(startHeight+startY-e.clientY<80)service.toggleBottomPanel(snapshot.bottomPanel!)};window.addEventListener('pointermove',move);window.addEventListener('pointerup',up)}}/><div className="dvw-bottom-head">
      {terminalAvailable&&<button type="button" className="dvw-bottom-title" aria-pressed={snapshot.bottomPanel==='terminal'}
        onClick={()=>{if(snapshot.bottomPanel!=='terminal')service.toggleBottomPanel('terminal')}}>终端</button>}
      <button type="button" className="dvw-bottom-title" aria-pressed={snapshot.bottomPanel==='problems'}
        onClick={()=>{if(snapshot.bottomPanel!=='problems')service.toggleBottomPanel('problems')}}>问题</button>
      {SSHRemoteTerminal&&retainedSshTerminalSession===sessionId&&<button type="button" className="dvw-bottom-title" aria-pressed={sshTerminalSelected}
        onClick={()=>{if(!sshTerminalSelected)service.toggleBottomPanel('ssh-terminal')}}>SSH 终端</button>}
      {snapshot.bottomPanel!=='terminal'&&snapshot.bottomPanel!=='problems'&&snapshot.bottomPanel!=='ssh-terminal'&&snapshot.bottomPanel!=='debug'&&<span className="dvw-bottom-title" data-active="true">{panels.find(p=>p.id===snapshot.bottomPanel)?.title??snapshot.bottomPanel}</span>}
      {panels.some(panel=>panel.id==='debug')&&<button type="button" className="dvw-bottom-title" aria-pressed={snapshot.bottomPanel==='debug'}
        onClick={()=>{if(snapshot.bottomPanel!=='debug')service.toggleBottomPanel('debug')}}>调试</button>}
      <button type="button" className="dvw-icon" style={{marginLeft:'auto'}} title="关闭底部面板" aria-label="关闭底部面板"
        onClick={()=>service.toggleBottomPanel(snapshot.bottomPanel!)}><Icon name="close"/></button>
    </div><div className="dvw-bottom-body">
      {Terminal&&workspace&&(terminalSelected||retainedTerminalSession===sessionId)&&<div hidden={!terminalSelected} style={{height:'100%'}}>
        <Terminal sessionId={sessionId} cwd={workspace.cwd} visible={terminalSelected} colorScheme={colorScheme} onOpenFile={openPath} onAskDsh={askAboutTerminalSelection}/>
      </div>}
      {SSHRemoteTerminal&&workspace&&retainedSshTerminalSession===sessionId&&<div hidden={!sshTerminalSelected} style={{height:'100%'}}>
        <SSHRemoteTerminal sessionId={sessionId} cwd={workspace.cwd} visible colorScheme={colorScheme}/>
      </div>}
      {snapshot.bottomPanel==='problems'?<ProblemsPanel problems={problems} onOpen={openPath} onAskDsh={askAboutProblem}/>:!terminalSelected&&!sshTerminalSelected&&Panel&&workspace&&<Panel sessionId={sessionId} cwd={workspace.cwd} visible colorScheme={colorScheme}/>}
    </div></section>}
    {renamePreview!==undefined&&<div className="dvw-confirm-backdrop" onMouseDown={()=>renameDecision.current?.(false)}>
      <section className="dvw-confirm dvw-rename-preview" role="dialog" aria-modal="true" aria-labelledby="dvw-rename-preview-title"
        onMouseDown={event=>event.stopPropagation()} onKeyDown={event=>{if(event.key==='Escape'){event.stopPropagation();renameDecision.current?.(false)}}}>
        <h2 id="dvw-rename-preview-title">预览重命名</h2>
        <p>将编辑 {renamePreview.length} 个文件，应用后可在编辑器中检查并保存。</p>
        <div className="dvw-rename-preview-list">{renamePreview.map((file,index)=><details key={`${file.path}:${index}`} open>
          <summary>{file.path}（{file.changes.length} 处）</summary>
          {file.changes.slice(0,50).map((change,index)=><div key={index}><span>{change.line}</span><del>{change.before}</del><ins>{change.after}</ins></div>)}
          {file.changes.length>50&&<small>其余 {file.changes.length-50} 处更改</small>}
        </details>)}</div>
        <footer>
          <button type="button" autoFocus onClick={()=>renameDecision.current?.(false)}>取消</button>
          <button type="button" onClick={()=>renameDecision.current?.(true)}>应用重命名</button>
        </footer>
      </section>
    </div>}
    <footer className="dvw-status"><div className="dvw-status-git" ref={setGitStatusSlot}/>{watchSkipped.length > 0 && <span className="dvw-status-warn" title={watchSkipped.map(row => `${row.path}（${row.reason === 'link' ? '符号链接' : row.reason === 'ignored' ? '已忽略' : row.reason}）`).join('\n')}>已跳过 {watchSkipped.length} 个不监听的路径</span>}<button type="button" className="dvw-icon dvw-status-problems" title="问题" aria-label="问题" onClick={()=>service.toggleBottomPanel('problems')}>
      <span><Icon name="error"/>{problems.filter(problem=>problem.marker.severity===8).length}</span>
      <span><Icon name="warning"/>{problems.filter(problem=>problem.marker.severity===4).length}</span>
    </button><span className="dvw-status-path" title={workspace?.cwd??cwd}>{workspace?.cwd??cwd??''}</span>{activeTab?.referenceUri!==undefined&&<span><Icon name="lock"/> 只读</span>}{activeTab?.external && activeTab.dirty && <>
      <span>磁盘文件已变化</span>
      <button type="button" className="dvw-status-action" title="重新载入磁盘版本" onClick={() => void reloadExternal(activeTab)}>重新载入</button>
    </>}<button className="dvw-status-action" title={debugPath===undefined?'先打开工作区内的源文件':'调试当前文件（F5）'} disabled={debugPath===undefined} onClick={()=>{ if(sessionId!==undefined&&debugPath!==undefined) debugController.start(sessionId,debugPath,'',debugController.getSnapshot().adapterId) }}>▶ 调试</button><button className="dvw-status-action" title={debugPath===undefined?'先打开工作区内的源文件':'直接运行当前文件（不调试）'} disabled={debugPath===undefined} onClick={()=>{ if(sessionId!==undefined&&debugPath!==undefined) debugController.run(sessionId,debugPath,'') }}>▷ 运行</button><button className="dvw-icon" style={{color:'inherit',marginLeft:'auto'}} onClick={()=>service.hide()}>返回 DSH</button></footer>
  </div>
}
