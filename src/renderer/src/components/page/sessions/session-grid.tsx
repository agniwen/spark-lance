import { FolderIcon } from '@phosphor-icons/react/dist/csr/Folder'
import { GitBranchIcon } from '@phosphor-icons/react/dist/csr/GitBranch'
import { GitForkIcon } from '@phosphor-icons/react/dist/csr/GitFork'
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus'
import { XIcon } from '@phosphor-icons/react/dist/csr/X'
import {
  chooseAddPanelDirection,
  computeDropPreview
} from '@renderer/components/layout/panes/pane-drop-zone'
import { usePaneDrag } from '@renderer/components/layout/panes/use-pane-drag'
import type { UsePaneDragResult } from '@renderer/components/layout/panes/use-pane-drag'
import { Button } from '@renderer/components/ui/button'
import { Menu, MenuItem, MenuPopup, MenuTrigger } from '@renderer/components/ui/menu'
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue
} from '@renderer/components/ui/select'
import { useWorkspaceHotkey } from '@renderer/hooks/use-workspace-hotkey'
import { disposeAgentStream } from '@renderer/lib/agent-stream'
import { shortcuts } from '@renderer/lib/shortcuts'
import {
  addTilingPanel,
  measureTilingLayout,
  moveTilingPanel,
  removeTilingPanel,
  resizeTilingLayout
} from '@renderer/lib/tiling/layout'
import type { TilingSash, TilingSide } from '@renderer/lib/tiling/layout'
import { TilingSurface, useTilingViewport } from '@renderer/lib/tiling/surface'
import type { EnvMode, GitRepoInfoDto, SessionDto } from '../../../../../shared/contract'
import { memo, useCallback, useId, useMemo, useRef, useState } from 'react'
import { SessionChatPane } from './session-chat-pane'
import { SessionProvider } from './session-context'
import type { SessionContextValue } from './session-context'
import { SessionDiffPane } from './session-diff-pane'
import {
  deserializeSessionLayout,
  PRIMARY_PANEL_ID,
  serializeSessionLayout
} from './session-layout-codec'
import type { GridPanelParams, SessionTilingState } from './session-layout-codec'
import { SessionTerminalPane } from './session-terminal-pane'
import { getPanelMeta, panelRegistry } from './workbench-panel-registry'
import type { PanelKind } from './workbench-panel-registry'

const minPanelWidth = 220
const minPanelHeight = 150
const gridGap = 4

export function panelStreamId(sessionId: string, panelId: string): string {
  return `session-${sessionId}:${panelId}`
}

const GridPanelView = memo(function GridPanelView({
  id,
  streamId,
  params,
  isTop,
  isTopLeft,
  isTopRight,
  isOnlyPanel,
  isDragging,
  composerFooter,
  startPanelDrag,
  closePanel
}: {
  readonly id: string
  readonly streamId: string
  readonly params: GridPanelParams
  readonly isTop: boolean
  readonly isTopLeft: boolean
  readonly isTopRight: boolean
  readonly isOnlyPanel: boolean
  readonly isDragging: boolean
  readonly composerFooter?: React.ReactNode
  readonly startPanelDrag: UsePaneDragResult['startPanelDrag']
  readonly closePanel: (id: string) => void
}): React.JSX.Element {
  const meta = getPanelMeta(params.kind)
  const Icon = meta.icon
  const isPrimary = params.kind === 'primary-chat'
  const headingId = useId()

  return (
    <div
      className="grid-panel"
      data-grid-top={isTop || undefined}
      data-grid-top-left={isTopLeft || undefined}
      data-grid-top-right={isTopRight || undefined}
    >
      <div className="grid-panel-header">
        <div className="grid-panel-pill" data-dragging={isDragging}>
          {isOnlyPanel ? (
            <div className="grid-panel-title">
              <Icon className="shrink-0" size={14} />
              <span className="truncate">{params.title}</span>
            </div>
          ) : (
            <div
              aria-label={`Drag ${params.title}`}
              className="grid-panel-title"
              onPointerDown={(event) => startPanelDrag(event, { id, title: params.title })}
              role="button"
              tabIndex={0}
            >
              <Icon className="shrink-0" size={14} />
              <span className="truncate">{params.title}</span>
            </div>
          )}
          {meta.closable ? (
            <button
              aria-label={`Close ${params.title}`}
              className="grid-panel-close"
              onClick={() => closePanel(id)}
              type="button"
            >
              <XIcon size={12} />
            </button>
          ) : null}
        </div>

        {isTop ? <div className="grid-panel-header-drag" aria-hidden="true" /> : null}
      </div>

      <div className="grid-panel-body">
        {params.kind === 'diff' ? (
          <SessionDiffPane />
        ) : params.kind === 'terminal' ? (
          <SessionTerminalPane />
        ) : (
          <SessionChatPane
            composerFooter={isPrimary ? composerFooter : undefined}
            headingId={isPrimary ? headingId : undefined}
            headingLevel={isPrimary ? 'h1' : 'h2'}
            inputLabel={isPrimary ? 'Task prompt' : `${params.title} prompt`}
            panelId={id}
            streamId={streamId}
            title={params.title}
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
  readonly repoInfo: GitRepoInfoDto | null
  readonly hotkeysEnabled: boolean
  readonly onUpdateLayout: (sessionId: string, layoutJson: string, activePanelId: string) => void
  readonly onChangeDraftEnv: (sessionId: string, envMode: EnvMode, branch: string | null) => void
  readonly onBeforeFirstSend: (sessionId: string, prompt: string) => Promise<boolean>
}

export function SessionGrid({
  session,
  roots,
  repoInfo,
  hotkeysEnabled,
  onUpdateLayout,
  onChangeDraftEnv,
  onBeforeFirstSend
}: SessionGridProps): React.JSX.Element {
  const stageRef = useRef<HTMLDivElement>(null)
  const surfaceRef = useRef<HTMLDivElement>(null)
  const ghostRef = useRef<HTMLDivElement>(null)
  const nextSequence = useRef(0)
  const composerInsertsRef = useRef(new Map<string, (text: string) => void>())

  const [tiling, setTiling] = useState<SessionTilingState>(() =>
    deserializeSessionLayout(session.layoutJson, session.activePanelId)
  )
  const { width, height } = useTilingViewport(surfaceRef)
  const bounds = useMemo(
    () => ({ width, height, minWidth: minPanelWidth, minHeight: minPanelHeight, gap: gridGap }),
    [width, height]
  )
  const layout = useMemo(() => measureTilingLayout(tiling.tree, bounds), [tiling.tree, bounds])

  const commitTiling = useCallback(
    (updater: (current: SessionTilingState) => SessionTilingState): void => {
      setTiling((current) => {
        const next = updater(current)
        if (next === current) {
          return current
        }
        onUpdateLayout(session.id, serializeSessionLayout(next), next.activeId)
        return next
      })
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

  const openPanelKinds = useMemo(
    () => new Set([...tiling.panels.values()].map((panel) => panel.kind)),
    [tiling.panels]
  )

  const addPanel = useCallback(
    (kind: PanelKind): void => {
      const meta = getPanelMeta(kind)
      if (!meta.creatable) {
        return
      }
      if (meta.singleton && openPanelKinds.has(kind)) {
        return
      }
      nextSequence.current += 1
      const id = meta.singleton ? kind : `${kind}-${nextSequence.current}`
      const title = meta.defaultTitle
      commitTiling((current) => {
        if (meta.singleton && current.panels.has(id)) {
          return current
        }
        const rect = measureTilingLayout(current.tree, bounds).panels.get(current.activeId)
        if (!rect) {
          return current
        }
        const direction = chooseAddPanelDirection(
          rect.width,
          rect.height,
          minPanelWidth + gridGap / 2,
          minPanelHeight + gridGap / 2
        )
        const tree = addTilingPanel(
          current.tree,
          id,
          current.activeId,
          direction === 'below' ? 'bottom' : 'right',
          bounds
        )
        return tree === current.tree
          ? current
          : { tree, activeId: id, panels: new Map(current.panels).set(id, { kind, title }) }
      })
    },
    [bounds, commitTiling, openPanelKinds]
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

  useWorkspaceHotkey(shortcuts.toggleSidePanel.hotkey, () => addPanel('side-chat'), hotkeysEnabled)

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

  const isMultiRoot = roots.length > 1
  const isScratch = session.projectId === null
  const isSingleGitProject = !isScratch && !isMultiRoot && Boolean(repoInfo?.isGitRepo)

  const sessionContextValue = useMemo<SessionContextValue>(
    () => ({
      sessionId: session.id,
      projectId: session.projectId,
      roots,
      cwd: session.cwd,
      worktreePath: session.worktreePath,
      branch: session.branch,
      envMode: session.envMode,
      envLocked: session.envLocked,
      isMultiRoot,
      isScratch,
      onBeforeFirstSend: (prompt) => onBeforeFirstSend(session.id, prompt),
      registerComposerInsert,
      citeReference
    }),
    [
      citeReference,
      isMultiRoot,
      isScratch,
      onBeforeFirstSend,
      registerComposerInsert,
      roots,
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

  // Show Worktree / Branch controls below the composer as borderless ghost triggers on single-Git-repository Draft Sessions.
  // 仅在单 Git 仓库的 Draft Session 中于输入框下方以无边框 Ghost 样式显示 Worktree / 分支选择器。
  const draftEnvFooter =
    !session.envLocked && isSingleGitProject && repoInfo ? (
      <div className="session-draft-env-bar">
        <Select
          items={envModeItems}
          onValueChange={(value) => {
            if (value === 'local' || value === 'worktree') {
              onChangeDraftEnv(
                session.id,
                value,
                session.branch ?? repoInfo.currentBranch ?? repoInfo.branches[0] ?? null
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
              <GitForkIcon className="size-3.5 shrink-0" size={13} />
            ) : (
              <FolderIcon className="size-3.5 shrink-0" size={13} />
            )}
            <SelectValue />
          </SelectTrigger>
          <SelectPopup>
            <SelectItem value="local">Local</SelectItem>
            <SelectItem value="worktree">Worktree</SelectItem>
          </SelectPopup>
        </Select>

        {session.envMode === 'worktree' && repoInfo.branches.length > 0 ? (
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
              <GitBranchIcon className="size-3.5 shrink-0" size={13} />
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
                streamId={panelStreamId(session.id, id)}
                params={params}
                isTop={topPanelIds.has(id)}
                isTopLeft={topLeftPanelId === id}
                isTopRight={topRightPanelId === id}
                isOnlyPanel={panelOrder.length === 1}
                isDragging={draggingPanel?.id === id}
                composerFooter={params.kind === 'primary-chat' ? draftEnvFooter : undefined}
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
          <Menu>
            <MenuTrigger
              render={
                <Button
                  aria-label="Add panel"
                  className="workspace-sidebar-toggle"
                  size="icon-xs"
                  title="Add panel"
                  variant="ghost"
                >
                  <span className="workspace-icon" aria-hidden="true">
                    <PlusIcon size={16} />
                  </span>
                </Button>
              }
            />
            <MenuPopup align="end" side="bottom" sideOffset={6}>
              {panelRegistry
                .filter((panel) => panel.creatable)
                .map((panel) => {
                  const Icon = panel.icon
                  const singletonTaken = panel.singleton && openPanelKinds.has(panel.kind)
                  const scratchDisabled = panel.kind === 'diff' && isScratch
                  return (
                    <MenuItem
                      disabled={!canAdd || singletonTaken || scratchDisabled}
                      key={panel.kind}
                      onSelect={() => addPanel(panel.kind)}
                    >
                      <Icon size={16} />
                      <span>{panel.label}</span>
                    </MenuItem>
                  )
                })}
            </MenuPopup>
          </Menu>
        </div>

        {draggingPanel && DragIcon ? (
          <div
            ref={ghostRef}
            aria-hidden="true"
            className="pane-drag-ghost"
            style={{
              transform: `translate3d(${Math.round(draggingPanel.initialX)}px, ${Math.round(draggingPanel.initialY)}px, 0) translate(-50%, -50%)`
            }}
          >
            <DragIcon className="shrink-0" size={14} />
            <span>{draggingPanel.title}</span>
          </div>
        ) : null}
      </div>
    </SessionProvider>
  )
}
