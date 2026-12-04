import {
  chooseAddPanelDirection,
  computeDropPreview
} from '@renderer/components/layout/panes/pane-drop-zone'
import { usePaneDrag } from '@renderer/components/layout/panes/use-pane-drag'
import type { UsePaneDragResult } from '@renderer/components/layout/panes/use-pane-drag'
import { Button } from '@renderer/components/ui/button'
import { Menu, MenuItem, MenuPopup, MenuTrigger } from '@renderer/components/ui/menu'
import { useWorkspaceHotkey } from '@renderer/hooks/use-workspace-hotkey'
import { disposeAgentStream } from '@renderer/lib/agent-stream'
import {
  addDockPanel,
  dockPanel,
  measureDock,
  moveDockPanel,
  removeDockPanel,
  resizeDock
} from '@renderer/lib/dockview/layout'
import type { DockNode, DockSash, DockSide } from '@renderer/lib/dockview/layout'
import { DockSurface, useDockViewport } from '@renderer/lib/dockview/surface'
import { shortcuts } from '@renderer/lib/shortcuts'
import { memo, useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus'
import { XIcon } from '@phosphor-icons/react/dist/csr/X'
import { SessionChatPane } from './session-chat-pane'
import { getPanelMeta, panelRegistry } from './workbench-panel-registry'
import type { PanelKind } from './workbench-panel-registry'

const minPanelWidth = 220
const minPanelHeight = 150
const gridGap = 4

interface GridChatPanelParams {
  readonly kind: PanelKind
  readonly title: string
}

export function panelStreamId(tabId: number, panelId: string): string {
  return `tab-${tabId}:${panelId}`
}

const GridChatPanel = memo(function GridChatPanel({
  id,
  streamId,
  params,
  isTop,
  isTopLeft,
  isTopRight,
  isOnlyPanel,
  isDragging,
  startPanelDrag,
  closePanel
}: {
  readonly id: string
  readonly streamId: string
  readonly params: GridChatPanelParams
  readonly isTop: boolean
  readonly isTopLeft: boolean
  readonly isTopRight: boolean
  readonly isOnlyPanel: boolean
  readonly isDragging: boolean
  readonly startPanelDrag: UsePaneDragResult['startPanelDrag']
  readonly closePanel: (id: string) => void
}): React.JSX.Element {
  const meta = getPanelMeta(params.kind)
  const Icon = meta.icon
  const isPrimary = isOnlyPanel || isTopLeft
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
          <button
            aria-label={`Close ${params.title}`}
            className="grid-panel-close"
            onClick={() => closePanel(id)}
            type="button"
          >
            <XIcon size={12} />
          </button>
        </div>

        {isTop ? <div className="grid-panel-header-drag" aria-hidden="true" /> : null}
      </div>

      <div className="grid-panel-body">
        <SessionChatPane
          headingId={isPrimary ? headingId : undefined}
          headingLevel={isPrimary ? 'h1' : 'h2'}
          inputLabel={isPrimary ? 'Task prompt' : `${params.title} prompt`}
          streamId={streamId}
          title={params.title}
        />
      </div>
    </div>
  )
})

interface SessionDock {
  readonly tree: DockNode
  readonly panels: ReadonlyMap<string, GridChatPanelParams>
  readonly activeId: string
}

function createSessionDock(): SessionDock {
  const kind = 'side-chat'
  return {
    tree: dockPanel('main'),
    panels: new Map([['main', { kind, title: getPanelMeta(kind).defaultTitle }]]),
    activeId: 'main'
  }
}

export function SessionGrid({
  tabId,
  onCloseTab,
  onPanelsChange,
  hotkeysEnabled
}: {
  readonly tabId: number
  readonly onCloseTab: (tabId: number) => void
  readonly onPanelsChange: (tabId: number, panelIds: ReadonlyArray<string>) => void
  readonly hotkeysEnabled: boolean
}): React.JSX.Element {
  const stageRef = useRef<HTMLDivElement>(null)
  const surfaceRef = useRef<HTMLDivElement>(null)
  const ghostRef = useRef<HTMLDivElement>(null)
  const nextSequence = useRef(0)
  const [dock, setDock] = useState(createSessionDock)
  const { width, height } = useDockViewport(surfaceRef)
  const bounds = useMemo(
    () => ({ width, height, minWidth: minPanelWidth, minHeight: minPanelHeight, gap: gridGap }),
    [width, height]
  )
  const layout = useMemo(() => measureDock(dock.tree, bounds), [dock.tree, bounds])

  const activate = useCallback((id: string): void => {
    setDock((current) =>
      id === current.activeId || !current.panels.has(id) ? current : { ...current, activeId: id }
    )
  }, [])

  const handleDrop = useCallback(
    (sourcePanelId: string, targetPanelId: string, zone: DockSide): void => {
      setDock((current) => {
        const tree = moveDockPanel(current.tree, sourcePanelId, targetPanelId, zone, bounds)
        return tree === current.tree ? current : { ...current, tree, activeId: sourcePanelId }
      })
    },
    [bounds]
  )

  const { draggingPanel, dropPreview, startPanelDrag } = usePaneDrag({
    stageRef,
    ghostRef,
    onDrop: handleDrop
  })

  const addPanel = useCallback(
    (kind: PanelKind): void => {
      nextSequence.current += 1
      const id = `${kind}-${nextSequence.current}`
      const title = getPanelMeta(kind).defaultTitle
      setDock((current) => {
        const rect = measureDock(current.tree, bounds).panels.get(current.activeId)
        if (!rect) {
          return current
        }
        const direction = chooseAddPanelDirection(
          rect.width,
          rect.height,
          minPanelWidth + gridGap / 2,
          minPanelHeight + gridGap / 2
        )
        const tree = addDockPanel(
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
    [bounds]
  )

  const closePanel = useCallback(
    (panelId: string): void => {
      if (!dock.panels.has(panelId)) {
        return
      }
      if (dock.panels.size === 1) {
        onCloseTab(tabId)
        return
      }
      setDock((current) => {
        const tree = removeDockPanel(current.tree, panelId, bounds)
        if (tree === current.tree) {
          return current
        }
        const panels = new Map(current.panels)
        panels.delete(panelId)
        const activeId =
          current.activeId === panelId ? panels.keys().next().value : current.activeId
        return activeId === undefined ? current : { tree, panels, activeId }
      })
      disposeAgentStream(panelStreamId(tabId, panelId))
    },
    [bounds, dock.panels, onCloseTab, tabId]
  )

  const handleResize = useCallback(
    (sash: DockSash, size: number): void => {
      setDock((current) => {
        const base = current.tree === layout.root ? layout : measureDock(current.tree, bounds)
        const tree = resizeDock(base, sash, size)
        return tree === current.tree ? current : { ...current, tree }
      })
    },
    [bounds, layout]
  )

  useWorkspaceHotkey(shortcuts.toggleSidePanel.hotkey, () => addPanel('side-chat'), hotkeysEnabled)

  const { topPanelIds, topLeftPanelId, topRightPanelId } = useMemo(() => {
    const topPanels = [...layout.panels].flatMap(([id, rect]) => (rect.top === 0 ? [id] : []))
    return {
      topPanelIds: new Set(topPanels),
      topLeftPanelId: topPanels[0] ?? null,
      topRightPanelId: topPanels.at(-1) ?? null
    }
  }, [layout.panels])
  const panelOrder = useMemo(() => [...dock.panels.keys()], [dock.panels])
  useLayoutEffect(() => {
    onPanelsChange(tabId, panelOrder)
  }, [onPanelsChange, panelOrder, tabId])

  const targetRect = dropPreview && layout.panels.get(dropPreview.match.targetPanelId)
  const preview =
    dropPreview && targetRect
      ? {
          rect: computeDropPreview(targetRect, dropPreview.match.zone),
          visible: dropPreview.visible
        }
      : null
  const activeRect = layout.panels.get(dock.activeId)
  const canAdd =
    activeRect !== undefined &&
    (activeRect.width >= minPanelWidth * 2 + gridGap ||
      activeRect.height >= minPanelHeight * 2 + gridGap)
  const DragIcon = panelRegistry[0].icon

  return (
    <div ref={stageRef} className="grid-stage" data-pane-dragging="false">
      <DockSurface
        surfaceRef={surfaceRef}
        panelOrder={panelOrder}
        layout={layout}
        onActivate={activate}
        onResize={handleResize}
        renderPanel={(id) => {
          const params = dock.panels.get(id)
          return params ? (
            <GridChatPanel
              id={id}
              streamId={panelStreamId(tabId, id)}
              params={params}
              isTop={topPanelIds.has(id)}
              isTopLeft={topLeftPanelId === id}
              isTopRight={topRightPanelId === id}
              isOnlyPanel={panelOrder.length === 1}
              isDragging={draggingPanel?.id === id}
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
      </DockSurface>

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
            {panelRegistry.map((panel) => {
              const Icon = panel.icon
              return (
                <MenuItem disabled={!canAdd} key={panel.kind} onClick={() => addPanel(panel.kind)}>
                  <Icon size={16} />
                  <span>{panel.label}</span>
                </MenuItem>
              )
            })}
          </MenuPopup>
        </Menu>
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
          <DragIcon className="shrink-0" size={14} />
          <span>{draggingPanel.title}</span>
        </div>
      ) : null}
    </div>
  )
}
