import { chooseAddPanelDirection } from '@renderer/components/layout/panes/pane-drop-zone'
import type { PaneDropZone } from '@renderer/components/layout/panes/pane-drop-zone'
import { usePaneDrag } from '@renderer/components/layout/panes/use-pane-drag'
import { Button } from '@renderer/components/ui/button'
import { Menu, MenuItem, MenuPopup, MenuTrigger } from '@renderer/components/ui/menu'
import { useWorkspaceHotkey } from '@renderer/hooks/use-workspace-hotkey'
import { disposeAgentStream } from '@renderer/lib/agent-stream'
import { shortcuts } from '@renderer/lib/shortcuts'
import { DockviewReact } from 'dockview-react'
import type {
  DockviewApi,
  DockviewReadyEvent,
  DockviewTheme,
  IDockviewPanelProps
} from 'dockview-react'
import { memo, useCallback, useMemo, useRef } from 'react'
import { SidebarSimpleIcon } from '@phosphor-icons/react/dist/csr/SidebarSimple'
import { XIcon } from '@phosphor-icons/react/dist/csr/X'
import { SessionChatPane } from './session-chat-pane'
import { SessionGridProvider, useSessionGridContext } from './session-grid-context'
import { useGridLayoutTracker } from './use-grid-layout-tracker'
import { getPanelMeta, panelRegistry } from './workbench-panel-registry'
import type { PanelKind } from './workbench-panel-registry'

const minPanelWidth = 220
const minPanelHeight = 150
const gridGap = 4

const sparkGridTheme: DockviewTheme = {
  name: 'spark-lance',
  className: 'spark-gridview-theme',
  gap: gridGap
}

interface GridChatPanelParams {
  readonly kind: PanelKind
  readonly title: string
}

const GridChatPanel = memo(function GridChatPanel({
  api,
  params
}: IDockviewPanelProps<GridChatPanelParams>): React.JSX.Element {
  const {
    panelCount,
    topPanelIds,
    topLeftPanelId,
    topRightPanelId,
    draggingPanelId,
    startPanelDrag,
    closePanel
  } = useSessionGridContext()

  const meta = getPanelMeta(params.kind)
  const Icon = meta.icon
  const isTop = topPanelIds.has(api.id)
  const isTopLeft = topLeftPanelId === api.id
  const isTopRight = topRightPanelId === api.id
  const showHeaderControls = panelCount > 1
  const isPrimary = panelCount === 1 || isTopLeft

  return (
    <div
      className="grid-panel"
      data-grid-panel-id={api.id}
      data-grid-top={isTop || undefined}
      data-grid-top-left={isTopLeft || undefined}
      data-grid-top-right={isTopRight || undefined}
    >
      <div className="grid-panel-header">
        {showHeaderControls ? (
          <div className="grid-panel-pill" data-dragging={draggingPanelId === api.id}>
            <div
              aria-label={`Drag ${params.title}`}
              className="grid-panel-title"
              onPointerDown={(event) => startPanelDrag(event, { id: api.id, title: params.title })}
              role="button"
              tabIndex={0}
            >
              <Icon className="shrink-0" size={14} />
              <span className="truncate">{params.title}</span>
            </div>
            <button
              aria-label={`Close ${params.title}`}
              className="grid-panel-close"
              onClick={() => closePanel(api.id)}
              onPointerDown={(event) => event.stopPropagation()}
              type="button"
            >
              <XIcon size={12} />
            </button>
          </div>
        ) : null}

        {isTop ? <div className="grid-panel-header-drag" aria-hidden="true" /> : null}
      </div>

      <div className="grid-panel-body">
        <SessionChatPane
          headingId={isPrimary ? 'session-title' : undefined}
          headingLevel={isPrimary ? 'h1' : 'h2'}
          inputLabel={isPrimary ? 'Task prompt' : `${params.title} prompt`}
          streamId={api.id}
          title={params.title}
        />
      </div>
    </div>
  )
})

const gridComponents = {
  chat: GridChatPanel
}

export function SessionGrid(): React.JSX.Element {
  const stageRef = useRef<HTMLDivElement>(null)
  const ghostRef = useRef<HTMLDivElement>(null)
  const apiRef = useRef<DockviewApi | null>(null)
  const nextSequence = useRef(0)

  const { summary, attachApi, scheduleSync } = useGridLayoutTracker(stageRef)

  const handleDrop = useCallback(
    (sourcePanelId: string, targetPanelId: string, zone: PaneDropZone): void => {
      const api = apiRef.current
      if (!api || sourcePanelId === targetPanelId) {
        return
      }
      const sourcePanel = api.getPanel(sourcePanelId)
      const targetPanel = api.getPanel(targetPanelId)
      if (!sourcePanel || !targetPanel || sourcePanel.group === targetPanel.group) {
        return
      }
      sourcePanel.api.moveTo({
        group: targetPanel.group,
        position: zone
      })
      scheduleSync()
    },
    [scheduleSync]
  )

  const { draggingPanel, dropMatch, startPanelDrag } = usePaneDrag({
    stageRef,
    ghostRef,
    onDrop: handleDrop
  })

  const addPanel = useCallback(
    (kind: PanelKind): void => {
      const api = apiRef.current
      if (!api) {
        return
      }
      const meta = getPanelMeta(kind)
      nextSequence.current += 1
      const id = `${kind}-${nextSequence.current}`
      const title = meta.defaultTitle
      const activePanel = api.activePanel ?? api.panels.at(-1)
      const direction = activePanel
        ? chooseAddPanelDirection(
            activePanel.api.width,
            activePanel.api.height,
            minPanelWidth,
            minPanelHeight
          )
        : 'right'

      const panel = api.addPanel<GridChatPanelParams>({
        id,
        component: 'chat',
        minimumWidth: minPanelWidth,
        minimumHeight: minPanelHeight,
        params: {
          kind,
          title
        },
        position: activePanel
          ? {
              referencePanel: activePanel.id,
              direction
            }
          : undefined
      })
      panel.group.header.hidden = true
      scheduleSync()
    },
    [scheduleSync]
  )

  const closePanel = useCallback(
    (panelId: string): void => {
      const api = apiRef.current
      if (!api || api.panels.length <= 1) {
        return
      }
      const panel = api.getPanel(panelId)
      if (!panel) {
        return
      }
      api.removePanel(panel)
      disposeAgentStream(panelId)
      scheduleSync()
    },
    [scheduleSync]
  )

  const handleReady = useCallback(
    (event: DockviewReadyEvent): void => {
      apiRef.current = event.api
      attachApi(event.api)

      if (event.api.panels.length === 0) {
        const mainPanel = event.api.addPanel<GridChatPanelParams>({
          id: 'main',
          component: 'chat',
          minimumWidth: minPanelWidth,
          minimumHeight: minPanelHeight,
          params: {
            kind: 'side-chat',
            title: getPanelMeta('side-chat').defaultTitle
          }
        })
        mainPanel.group.header.hidden = true
      }
      scheduleSync()
    },
    [attachApi, scheduleSync]
  )

  useWorkspaceHotkey(shortcuts.toggleSidePanel.hotkey, () => addPanel('side-chat'))

  const contextValue = useMemo(
    () => ({
      panelCount: summary.panelCount,
      topPanelIds: summary.topPanelIds,
      topLeftPanelId: summary.topLeftPanelId,
      topRightPanelId: summary.topRightPanelId,
      draggingPanelId: draggingPanel?.id ?? null,
      startPanelDrag,
      closePanel
    }),
    [summary, draggingPanel?.id, startPanelDrag, closePanel]
  )

  const DragIcon = panelRegistry[0].icon

  return (
    <SessionGridProvider value={contextValue}>
      <div ref={stageRef} className="grid-stage" data-pane-dragging="false">
        <DockviewReact
          className="spark-gridview"
          components={gridComponents}
          disableDnd
          disableFloatingGroups
          onReady={handleReady}
          proportionalLayout
          theme={sparkGridTheme}
        />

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
                    <SidebarSimpleIcon className="-scale-x-100" size={16} />
                  </span>
                </Button>
              }
            />
            <MenuPopup align="end" side="bottom" sideOffset={6}>
              {panelRegistry.map((panel) => {
                const Icon = panel.icon
                return (
                  <MenuItem key={panel.kind} onClick={() => addPanel(panel.kind)}>
                    <Icon size={16} />
                    <span>{panel.label}</span>
                  </MenuItem>
                )
              })}
            </MenuPopup>
          </Menu>
        </div>

        {dropMatch ? (
          <div
            aria-hidden="true"
            className="grid-drop-overlay"
            style={{
              left: `${dropMatch.overlay.left}px`,
              top: `${dropMatch.overlay.top}px`,
              width: `${dropMatch.overlay.width}px`,
              height: `${dropMatch.overlay.height}px`
            }}
          />
        ) : null}

        {draggingPanel ? (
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
    </SessionGridProvider>
  )
}
