import {
  CloseIcon,
  FolderIcon,
  GitBranchIcon,
  PlusIcon,
  WorktreeIcon
} from '@renderer/components/icons'
import { computeDropPreview } from '@renderer/components/layout/panes/pane-drop-zone'
import { usePaneDrag } from '@renderer/components/layout/panes/use-pane-drag'
import type { UsePaneDragResult } from '@renderer/components/layout/panes/use-pane-drag'
import { Menu, MenuCheckboxItem, MenuTrigger, MenuPopup } from '@renderer/components/ui/menu'
import { Button } from '@renderer/components/ui/button'
import { Toolbar, ToolbarButton } from '@ui-sdk/react/toolbar'
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue
} from '@renderer/components/ui/select'
import { useAtomValue } from 'jotai'
import { matchesShortcut } from '@renderer/lib/shortcuts'
import { shortcutsAtom } from '@renderer/state/workspace/shortcut-atoms'
import { useWorkspaceHotkey } from '@renderer/hooks/use-workspace-hotkey'
import { disposeAgentStream } from '@renderer/lib/agent-stream'
import {
  measureTilingLayout,
  moveTilingPanel,
  removeTilingPanel,
  resizeTilingLayout
} from '@renderer/lib/tiling/layout'
import type { TilingSash, TilingSide } from '@renderer/lib/tiling/layout'
import { TilingSurface, useTilingViewport } from '@renderer/lib/tiling/surface'
import type { EnvMode, GitRepoInfoDto, SessionDto } from '../../../../../shared/contract'
import { memo, useCallback, useId, useMemo, useRef, useState } from 'react'
import { PanelUnreadDot } from './chat-unread'
import { InlineNameInput } from './inline-name-input'
import { SessionChatPane } from './session-chat-pane'
import { SessionProvider } from './session-context'
import type { SessionContextValue } from './session-context'
import { SessionDiffPane } from './session-diff-pane'
import { deserializeSessionLayout, panelStreamId, PRIMARY_PANEL_ID } from './session-layout-codec'
import type { GridPanelParams, SessionTilingState } from './session-layout-codec'
import { SessionTerminalPane } from './session-terminal-pane'
import { addSessionPanel, chooseSessionPanel, panelChoices } from './session-panels'
import { getPanelMeta } from './workbench-panel-registry'
import type { PanelKind, PanelMeta } from './workbench-panel-registry'

const minPanelWidth = 220
const minPanelHeight = 150
const gridGap = 4

const GridPanelView = memo(function GridPanelView({
  id,
  active,
  streamId,
  params,
  sessionTitle,
  onRename,
  isTop,
  isTopLeft,
  isTopRight,
  isOnlyPanel,
  isDragging,
  composerFooter,
  choices,
  choosePanel,
  focusPicker,
  startPanelDrag,
  closePanel
}: {
  readonly id: string
  readonly active: boolean
  readonly streamId: string
  readonly params: GridPanelParams
  readonly sessionTitle?: string
  readonly onRename?: (title: string) => void
  readonly isTop: boolean
  readonly isTopLeft: boolean
  readonly isTopRight: boolean
  readonly isOnlyPanel: boolean
  readonly isDragging: boolean
  readonly composerFooter?: React.ReactNode
  readonly choices?: ReadonlyArray<PanelMeta>
  readonly choosePanel: (id: string, kind: PanelKind) => void
  readonly focusPicker: boolean
  readonly startPanelDrag: UsePaneDragResult['startPanelDrag']
  readonly closePanel: (id: string) => void
}): React.JSX.Element {
  const meta = getPanelMeta(params.kind)
  const Icon = meta.icon
  const isPrimary = params.kind === 'primary-chat'
  const headingId = useId()
  const title = sessionTitle ?? params.title
  const [editing, setEditing] = useState(false)
  const keys = useAtomValue(shortcutsAtom)
  const interactive = !!onRename || !isOnlyPanel

  return (
    <div
      className="grid-panel"
      data-grid-top={isTop || undefined}
      data-grid-top-left={isTopLeft || undefined}
      data-grid-top-right={isTopRight || undefined}
    >
      <div className="grid-panel-header">
        <div className="grid-panel-pill" data-dragging={isDragging}>
          <div
            aria-label={isOnlyPanel ? (onRename ? 'Rename ' + title : undefined) : 'Drag ' + title}
            className="grid-panel-title"
            hidden={editing}
            data-draggable={!isOnlyPanel || undefined}
            onDoubleClick={onRename ? () => setEditing(true) : undefined}
            onKeyDown={(event) => {
              if (
                onRename &&
                !event.repeat &&
                (event.key === 'Enter' || matchesShortcut(event.nativeEvent, keys.renameSession))
              ) {
                event.preventDefault()
                setEditing(true)
              }
            }}
            onPointerDown={
              isOnlyPanel ? undefined : (event) => startPanelDrag(event, { id, title })
            }
            role={interactive ? 'button' : undefined}
            tabIndex={interactive ? 0 : undefined}
            title={title}
          >
            {Icon ? <Icon className="shrink-0" /> : null}
            <span className="truncate">{title}</span>
            {isPrimary || params.kind === 'side-chat' ? (
              <PanelUnreadDot streamId={streamId} closable={meta.closable} />
            ) : null}
          </div>
          {editing && onRename ? (
            <InlineNameInput
              className="w-60 min-w-0 bg-transparent leading-5 text-foreground outline-none"
              label="Session name"
              title={title}
              onFinish={(value) => {
                setEditing(false)
                if (value && value !== title) {
                  onRename(value)
                }
              }}
            />
          ) : null}
          {meta.closable ? (
            <button
              aria-label={`Close ${params.title}`}
              className="grid-panel-close"
              onClick={() => closePanel(id)}
              type="button"
            >
              <CloseIcon className="size-3.5" />
            </button>
          ) : null}
        </div>

        {isTop ? <div className="grid-panel-header-drag" aria-hidden="true" /> : null}
      </div>

      <div className="grid-panel-body">
        {params.kind === 'new' ? (
          <div className="flex min-h-0 overflow-auto">
            <Toolbar
              aria-label="Choose panel type"
              orientation="vertical"
              className="m-auto flex w-32 flex-col gap-1 p-1"
              loop
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  closePanel(id)
                }
              }}
            >
              {choices?.map(({ kind, icon: ChoiceIcon, label }, index) => (
                <ToolbarButton
                  key={kind}
                  autoFocus={focusPicker && index === 0}
                  render={
                    <Button
                      variant="ghost"
                      className="justify-start gap-3 px-4 text-sm font-normal"
                    />
                  }
                  onClick={() => choosePanel(id, kind)}
                >
                  {ChoiceIcon ? <ChoiceIcon aria-hidden="true" className="size-4" /> : null}
                  {label}
                </ToolbarButton>
              ))}
            </Toolbar>
          </div>
        ) : params.kind === 'diff' ? (
          <SessionDiffPane />
        ) : params.kind === 'terminal' ? (
          <SessionTerminalPane />
        ) : (
          <SessionChatPane
            active={active}
            composerFooter={isPrimary ? composerFooter : undefined}
            headingId={isPrimary ? headingId : undefined}
            headingLevel={isPrimary ? 'h1' : 'h2'}
            inputLabel={isPrimary ? 'Task prompt' : `${params.title} prompt`}
            panelId={id}
            streamId={streamId}
            title={title}
          />
        )}
      </div>
    </div>
  )
})

const envModeItems: Array<{ value: EnvMode; label: string }> = [
  { value: 'local', label: 'Local' },
  { value: 'worktree', label: 'Worktree' }
]

export interface SessionGridProps {
  readonly session: SessionDto
  readonly roots: ReadonlyArray<string>
  readonly repoInfoByRoot: ReadonlyMap<string, Array<GitRepoInfoDto>>
  readonly hotkeysEnabled: boolean
  readonly onRenameSession?: (sessionId: string, title: string) => void
  readonly onUpdateLayout: (sessionId: string, layout: SessionTilingState) => void
  readonly onChangeDraftEnv: (sessionId: string, envMode: EnvMode, branch: string | null) => void
  readonly onBeforeFirstSend: (
    sessionId: string,
    prompt: string,
    repositories: Array<GitRepoInfoDto>
  ) => Promise<SessionDto | null>
}

export function SessionGrid({
  session,
  roots: projectRoots,
  repoInfoByRoot,
  hotkeysEnabled,
  onUpdateLayout,
  onRenameSession,
  onChangeDraftEnv,
  onBeforeFirstSend
}: SessionGridProps): React.JSX.Element {
  const stageRef = useRef<HTMLDivElement>(null)
  const surfaceRef = useRef<HTMLDivElement>(null)
  const ghostRef = useRef<HTMLDivElement>(null)
  const addButtonRef = useRef<HTMLButtonElement>(null)
  const composerInsertsRef = useRef(new Map<string, (text: string) => void>())

  const [tiling, setTiling] = useState<SessionTilingState>(() =>
    deserializeSessionLayout(session.layoutJson, session.activePanelId)
  )
  const latestTiling = useRef(tiling)
  const { width, height } = useTilingViewport(surfaceRef)
  const bounds = useMemo(
    () => ({ width, height, minWidth: minPanelWidth, minHeight: minPanelHeight, gap: gridGap }),
    [width, height]
  )
  const layout = useMemo(() => measureTilingLayout(tiling.tree, bounds), [tiling.tree, bounds])

  const rename = useCallback(
    (title: string) => onRenameSession?.(session.id, title),
    [onRenameSession, session.id]
  )
  const sessionTitle =
    session.envLocked || session.title !== 'New session' ? session.title : undefined

  const commitTiling = useCallback(
    (updater: (current: SessionTilingState) => SessionTilingState): void => {
      const next = updater(latestTiling.current)
      if (next === latestTiling.current) {
        return
      }
      latestTiling.current = next
      setTiling(next)
      onUpdateLayout(session.id, next)
    },
    [onUpdateLayout, session.id]
  )

  const activate = useCallback(
    (id: string): void => {
      commitTiling((current) =>
        id === current.activeId || !current.panels.has(id) ? current : { ...current, activeId: id }
      )
    },
    [commitTiling]
  )

  const handleDrop = useCallback(
    (sourcePanelId: string, targetPanelId: string, zone: TilingSide): void => {
      commitTiling((current) => {
        const tree = moveTilingPanel(current.tree, sourcePanelId, targetPanelId, zone, bounds)
        return tree === current.tree ? current : { ...current, tree, activeId: sourcePanelId }
      })
    },
    [bounds, commitTiling]
  )

  const { draggingPanel, dropPreview, startPanelDrag } = usePaneDrag({
    stageRef,
    ghostRef,
    onDrop: handleDrop
  })

  const isScratch = session.projectId === null
  const choices = useMemo(() => panelChoices(tiling.panels, isScratch), [tiling.panels, isScratch])
  const addPanel = useCallback(
    (kind: PanelKind): void => {
      const id = `panel-${crypto.randomUUID()}`
      commitTiling((current) => addSessionPanel(current, id, kind, isScratch, bounds))
    },
    [bounds, commitTiling, isScratch]
  )
  const choosePanel = useCallback(
    (id: string, kind: PanelKind): void => {
      commitTiling((current) => chooseSessionPanel(current, id, kind, isScratch))
    },
    [commitTiling, isScratch]
  )

  const closePanel = useCallback(
    (panelId: string): void => {
      const target = tiling.panels.get(panelId)
      if (!target || !getPanelMeta(target.kind).closable) {
        return
      }
      commitTiling((current) => {
        const tree = removeTilingPanel(current.tree, panelId, bounds)
        if (tree === current.tree) {
          return current
        }
        const panels = new Map(current.panels)
        panels.delete(panelId)
        const activeId =
          current.activeId === panelId ? panels.keys().next().value : current.activeId
        return activeId === undefined ? current : { tree, panels, activeId }
      })
      if (target.kind === 'side-chat') {
        disposeAgentStream(panelStreamId(session.id, panelId))
      } else if (target.kind === 'new') {
        requestAnimationFrame(() => addButtonRef.current?.focus({ preventScroll: true }))
      }
    },
    [bounds, commitTiling, session.id, tiling.panels]
  )

  const handleResize = useCallback(
    (sash: TilingSash, size: number): void => {
      commitTiling((current) => {
        const base =
          current.tree === layout.root ? layout : measureTilingLayout(current.tree, bounds)
        const tree = resizeTilingLayout(base, sash, size)
        return tree === current.tree ? current : { ...current, tree }
      })
    },
    [bounds, commitTiling, layout]
  )

  useWorkspaceHotkey('toggleSidePanel', () => addPanel('side-chat'), hotkeysEnabled)

  const registerComposerInsert = useCallback(
    (panelId: string, insert: (text: string) => void): (() => void) => {
      composerInsertsRef.current.set(panelId, insert)
      return () => {
        composerInsertsRef.current.delete(panelId)
      }
    },
    []
  )

  const citeReference = useCallback(
    (text: string): void => {
      const target =
        composerInsertsRef.current.get(tiling.activeId) ??
        composerInsertsRef.current.get(PRIMARY_PANEL_ID)
      target?.(text)
    },
    [tiling.activeId]
  )

  const repositories = useMemo(
    () =>
      Array.from(
        new Map(
          projectRoots
            .flatMap((root) => repoInfoByRoot.get(root) ?? [])
            .map((repo) => [repo.rootPath, repo])
        ).values()
      ),
    [projectRoots, repoInfoByRoot]
  )
  const roots = useMemo(
    () =>
      session.worktrees?.map((entry) => entry.worktreePath) ??
      (session.worktreePath
        ? [session.worktreePath]
        : repositories.length
          ? repositories.map((repo) => repo.rootPath)
          : projectRoots),
    [projectRoots, repositories, session.worktreePath, session.worktrees]
  )
  const isMultiRoot = roots.length > 1
  const [selection, setSelection] = useState<{
    project: string | null
    roots: Array<string>
  } | null>(null)
  const eligible = useMemo(
    () => repositories.filter((repo) => !!repo.currentBranch),
    [repositories]
  )
  const selected = useMemo(
    () =>
      selection?.project === session.projectId
        ? eligible.filter((repo) => selection.roots.includes(repo.rootPath))
        : repositories.length <= 8
          ? eligible
          : [],
    [eligible, repositories.length, selection, session.projectId]
  )
  const repoInfo = eligible[0]

  const openWorkspaceDiff = useCallback(() => {
    const existing = Array.from(tiling.panels).find(([, panel]) => panel.kind === 'diff')
    if (existing) {
      activate(existing[0])
    } else {
      addPanel('diff')
    }
  }, [tiling.panels, activate, addPanel])

  const sessionContextValue = useMemo<SessionContextValue>(
    () => ({
      sessionId: session.id,
      projectId: session.projectId,
      roots,
      terminalRoots: session.worktreePath ? roots : projectRoots,
      cwd: session.cwd,
      worktreePath: session.worktreePath,
      branch: session.branch,
      envMode: session.envMode,
      envLocked: session.envLocked,
      isMultiRoot,
      isScratch,
      onBeforeFirstSend: (prompt) => onBeforeFirstSend(session.id, prompt, selected),
      openWorkspaceDiff,
      registerComposerInsert,
      citeReference
    }),
    [
      citeReference,
      openWorkspaceDiff,
      isMultiRoot,
      isScratch,
      onBeforeFirstSend,
      selected,
      registerComposerInsert,
      roots,
      projectRoots,
      session.branch,
      session.cwd,
      session.envLocked,
      session.envMode,
      session.id,
      session.projectId,
      session.worktreePath
    ]
  )

  const { topPanelIds, topLeftPanelId, topRightPanelId } = useMemo(() => {
    const topPanels = [...layout.panels].flatMap(([id, rect]) => (rect.top === 0 ? [id] : []))
    return {
      topPanelIds: new Set(topPanels),
      topLeftPanelId: topPanels[0] ?? null,
      topRightPanelId: topPanels.at(-1) ?? null
    }
  }, [layout.panels])
  const panelOrder = useMemo(() => [...tiling.panels.keys()], [tiling.panels])

  const targetRect = dropPreview && layout.panels.get(dropPreview.match.targetPanelId)
  const preview =
    dropPreview && targetRect
      ? {
          rect: computeDropPreview(targetRect, dropPreview.match.zone),
          visible: dropPreview.visible
        }
      : null
  const activeRect = layout.panels.get(tiling.activeId)
  const canAdd =
    activeRect !== undefined &&
    (activeRect.width >= minPanelWidth * 2 + gridGap ||
      activeRect.height >= minPanelHeight * 2 + gridGap)
  const DragIcon = draggingPanel
    ? getPanelMeta(tiling.panels.get(draggingPanel.id)?.kind ?? 'side-chat').icon
    : null

  const draftEnvFooter =
    !session.envLocked && !isScratch && repoInfo ? (
      <div className="session-draft-env-bar">
        <Select
          items={envModeItems}
          onValueChange={(value) => {
            if (value === 'local' || value === 'worktree') {
              onChangeDraftEnv(
                session.id,
                value,
                isMultiRoot
                  ? null
                  : (session.branch ?? repoInfo.currentBranch ?? repoInfo.branches[0] ?? null)
              )
            }
          }}
          value={session.envMode}
        >
          <SelectTrigger
            aria-label="Environment mode"
            className="h-6 min-h-6 w-auto min-w-0 px-2 text-xs"
            size="sm"
            variant="ghost"
          >
            {session.envMode === 'worktree' ? (
              <WorktreeIcon className="size-3.5 shrink-0" />
            ) : (
              <FolderIcon className="size-3.5 shrink-0" />
            )}
            <SelectValue />
          </SelectTrigger>
          <SelectPopup>
            <SelectItem value="local">Local</SelectItem>
            <SelectItem value="worktree">Worktree</SelectItem>
          </SelectPopup>
        </Select>

        {session.envMode === 'worktree' && isMultiRoot ? (
          <Menu>
            <MenuTrigger
              render={
                <Button
                  aria-label="Choose repositories"
                  variant="ghost"
                  size="xs"
                  className="gap-1.5 text-xs"
                />
              }
            >
              <GitBranchIcon className="size-3.5" />
              {selected.length} / {repositories.length} repos
            </MenuTrigger>
            <MenuPopup side="top" align="start">
              {repositories.map((repo) => (
                <MenuCheckboxItem
                  key={repo.rootPath}
                  value={repo.rootPath}
                  checked={selected.includes(repo)}
                  disabled={!repo.currentBranch}
                  onCheckedChange={(checked) =>
                    setSelection({
                      project: session.projectId,
                      roots: eligible
                        .filter((item) => (item === repo ? checked : selected.includes(item)))
                        .map((item) => item.rootPath)
                    })
                  }
                >
                  <span className="grid max-w-72 text-xs" title={repo.rootPath}>
                    <span className="truncate">
                      {repo.rootPath.split(/[\\/]/).at(-1)} · {repo.currentBranch ?? 'No commits'}
                    </span>
                    <span className="truncate text-muted-foreground">{repo.rootPath}</span>
                  </span>
                </MenuCheckboxItem>
              ))}
            </MenuPopup>
          </Menu>
        ) : session.envMode === 'worktree' && repoInfo.branches.length > 0 ? (
          <Select
            onValueChange={(value) => {
              if (value !== null) {
                onChangeDraftEnv(session.id, 'worktree', value)
              }
            }}
            value={session.branch ?? repoInfo.currentBranch ?? repoInfo.branches[0]}
          >
            <SelectTrigger
              aria-label="Base branch"
              className="h-6 min-h-6 w-auto min-w-0 px-2 text-xs"
              size="sm"
              variant="ghost"
            >
              <GitBranchIcon className="size-3.5 shrink-0" />
              <SelectValue />
            </SelectTrigger>
            <SelectPopup>
              {repoInfo.branches.map((branchName) => (
                <SelectItem key={branchName} value={branchName}>
                  {branchName}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        ) : null}
      </div>
    ) : null

  return (
    <SessionProvider value={sessionContextValue}>
      <div ref={stageRef} className="grid-stage" data-pane-dragging="false">
        <TilingSurface
          surfaceRef={surfaceRef}
          panelOrder={panelOrder}
          layout={layout}
          onActivate={activate}
          onResize={handleResize}
          renderPanel={(id) => {
            const params = tiling.panels.get(id)
            return params ? (
              <GridPanelView
                id={id}
                active={tiling.activeId === id}
                streamId={panelStreamId(session.id, id)}
                params={params}
                sessionTitle={params.kind === 'primary-chat' ? sessionTitle : undefined}
                onRename={params.kind === 'primary-chat' && onRenameSession ? rename : undefined}
                isTop={topPanelIds.has(id)}
                isTopLeft={topLeftPanelId === id}
                isTopRight={topRightPanelId === id}
                isOnlyPanel={panelOrder.length === 1}
                isDragging={draggingPanel?.id === id}
                composerFooter={params.kind === 'primary-chat' ? draftEnvFooter : undefined}
                choices={params.kind === 'new' ? choices : undefined}
                choosePanel={choosePanel}
                focusPicker={params.kind === 'new' && tiling.activeId === id}
                startPanelDrag={startPanelDrag}
                closePanel={closePanel}
              />
            ) : null
          }}
        >
          {preview ? (
            <div
              aria-hidden="true"
              className="grid-drop-overlay"
              data-visible={preview.visible}
              style={preview.rect}
            />
          ) : null}
        </TilingSurface>

        <div className="grid-stage-actions">
          <Button
            ref={addButtonRef}
            aria-label="Add panel"
            className="workspace-sidebar-toggle"
            size="icon-xs"
            title="Add panel"
            variant="ghost"
            disabled={!canAdd}
            onClick={() => addPanel('new')}
          >
            <span className="workspace-icon" aria-hidden="true">
              <PlusIcon />
            </span>
          </Button>
        </div>

        {draggingPanel ? (
          <div
            ref={ghostRef}
            aria-hidden="true"
            className="pane-drag-ghost"
            style={{
              transform: `translate3d(${Math.round(draggingPanel.initialX)}px, ${Math.round(draggingPanel.initialY)}px, 0) translate(-50%, -50%)`
            }}
          >
            {DragIcon ? <DragIcon className="shrink-0" /> : null}
            <span className="max-w-60 truncate">{draggingPanel.title}</span>
          </div>
        ) : null}
      </div>
    </SessionProvider>
  )
}
