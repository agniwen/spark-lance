import { useCallback, useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react'
import { findGridDropTarget } from './pane-drop-zone'
import type { DropRect, GridDropMatch, GridDropTarget, PaneDropZone } from './pane-drop-zone'

const dragThresholdPx = 5

export interface DraggingPanelInfo {
  readonly id: string
  readonly title: string
  readonly initialX: number
  readonly initialY: number
}

export interface UsePaneDragOptions {
  readonly stageRef: RefObject<HTMLElement | null>
  readonly ghostRef: RefObject<HTMLElement | null>
  readonly onDrop: (sourcePanelId: string, targetPanelId: string, zone: PaneDropZone) => void
}

export interface UsePaneDragResult {
  readonly draggingPanel: DraggingPanelInfo | null
  readonly dropMatch: GridDropMatch | null
  readonly startPanelDrag: (
    event: ReactPointerEvent<HTMLElement>,
    panel: { readonly id: string; readonly title: string }
  ) => void
}

interface ActiveDragSession {
  readonly pointerId: number
  readonly id: string
  readonly title: string
  readonly startX: number
  readonly startY: number
  active: boolean
  stageRect: DropRect | null
  targets: ReadonlyArray<GridDropTarget>
  lastX: number
  lastY: number
  dropMatch: GridDropMatch | null
  frame: number | null
  cleanup: () => void
}

function toDropRect(rect: DOMRect): DropRect {
  return {
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height
  }
}

function collectDropTargets(
  stage: HTMLElement,
  sourcePanelId: string
): ReadonlyArray<GridDropTarget> {
  const nodes = stage.querySelectorAll<HTMLElement>('[data-grid-panel-id]')
  const targets: Array<GridDropTarget> = []
  for (const node of nodes) {
    const panelId = node.dataset.gridPanelId
    if (!panelId || panelId === sourcePanelId) {
      continue
    }
    const rect = node.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) {
      continue
    }
    targets.push({
      panelId,
      rect: toDropRect(rect)
    })
  }
  return targets
}

function positionGhost(element: HTMLElement | null, clientX: number, clientY: number): void {
  if (!element) {
    return
  }
  element.style.transform = `translate3d(${Math.round(clientX)}px, ${Math.round(clientY)}px, 0) translate(-50%, -50%)`
}

function isSameDropMatch(a: GridDropMatch | null, b: GridDropMatch | null): boolean {
  if (a === b) {
    return true
  }
  if (!a || !b) {
    return false
  }
  return a.targetPanelId === b.targetPanelId && a.zone === b.zone
}

export function usePaneDrag({ stageRef, ghostRef, onDrop }: UsePaneDragOptions): UsePaneDragResult {
  const [draggingPanel, setDraggingPanel] = useState<DraggingPanelInfo | null>(null)
  const [dropMatch, setDropMatch] = useState<GridDropMatch | null>(null)
  const sessionRef = useRef<ActiveDragSession | null>(null)
  const onDropRef = useRef(onDrop)

  useEffect(() => {
    onDropRef.current = onDrop
  }, [onDrop])

  useEffect(() => {
    return () => {
      sessionRef.current?.cleanup()
    }
  }, [])

  const startPanelDrag = useCallback(
    (
      event: ReactPointerEvent<HTMLElement>,
      panel: { readonly id: string; readonly title: string }
    ): void => {
      if (!event.isPrimary || event.button !== 0 || sessionRef.current) {
        return
      }

      const startX = event.clientX
      const startY = event.clientY
      const pointerId = event.pointerId

      const finish = (commit: boolean): void => {
        const current = sessionRef.current
        if (!current) {
          return
        }
        sessionRef.current = null
        current.cleanup()

        if (current.active) {
          const stage = stageRef.current
          if (stage) {
            stage.dataset.paneDragging = 'false'
          }
          try {
            if (commit && current.dropMatch) {
              onDropRef.current(current.id, current.dropMatch.targetPanelId, current.dropMatch.zone)
            }
          } finally {
            setDraggingPanel(null)
            setDropMatch(null)
          }
        }
      }

      const handlePointerMove = (moveEvent: PointerEvent): void => {
        const current = sessionRef.current
        if (current?.pointerId !== moveEvent.pointerId) {
          return
        }

        current.lastX = moveEvent.clientX
        current.lastY = moveEvent.clientY

        if (!current.active) {
          const distance = Math.hypot(
            moveEvent.clientX - current.startX,
            moveEvent.clientY - current.startY
          )
          if (distance < dragThresholdPx) {
            return
          }

          const stage = stageRef.current
          const stageRect = stage ? toDropRect(stage.getBoundingClientRect()) : null
          const targets = stage ? collectDropTargets(stage, current.id) : []
          if (!stage || !stageRect || targets.length === 0) {
            finish(false)
            return
          }

          current.active = true
          stage.dataset.paneDragging = 'true'
          current.stageRect = stageRect
          current.targets = targets

          const initialMatch = findGridDropTarget(
            moveEvent.clientX,
            moveEvent.clientY,
            current.targets,
            current.stageRect
          )
          current.dropMatch = initialMatch
          setDraggingPanel({
            id: current.id,
            title: current.title,
            initialX: moveEvent.clientX,
            initialY: moveEvent.clientY
          })
          setDropMatch(initialMatch)
          return
        }

        if (current.frame !== null) {
          return
        }

        current.frame = requestAnimationFrame(() => {
          current.frame = null
          positionGhost(ghostRef.current, current.lastX, current.lastY)
          if (!current.stageRect) {
            return
          }
          const nextMatch = findGridDropTarget(
            current.lastX,
            current.lastY,
            current.targets,
            current.stageRect
          )
          if (!isSameDropMatch(current.dropMatch, nextMatch)) {
            current.dropMatch = nextMatch
            setDropMatch(nextMatch)
          }
        })
      }

      const handlePointerUp = (upEvent: PointerEvent): void => {
        if (sessionRef.current?.pointerId !== upEvent.pointerId) {
          return
        }
        finish(true)
      }

      const handlePointerCancel = (cancelEvent: PointerEvent): void => {
        if (sessionRef.current?.pointerId !== cancelEvent.pointerId) {
          return
        }
        finish(false)
      }

      const handleWindowBlur = (): void => {
        finish(false)
      }

      const handleKeyDown = (keyEvent: KeyboardEvent): void => {
        if (keyEvent.key === 'Escape') {
          finish(false)
        }
      }

      const handleContextMenu = (): void => {
        finish(false)
      }

      const handleVisibilityChange = (): void => {
        if (document.hidden) {
          finish(false)
        }
      }

      const cleanup = (): void => {
        if (session.frame !== null) {
          cancelAnimationFrame(session.frame)
          session.frame = null
        }
        window.removeEventListener('pointermove', handlePointerMove)
        window.removeEventListener('pointerup', handlePointerUp)
        window.removeEventListener('pointercancel', handlePointerCancel)
        window.removeEventListener('blur', handleWindowBlur)
        window.removeEventListener('keydown', handleKeyDown)
        window.removeEventListener('contextmenu', handleContextMenu)
        document.removeEventListener('visibilitychange', handleVisibilityChange)
        const stage = stageRef.current
        if (stage?.dataset.paneDragging === 'true') {
          stage.dataset.paneDragging = 'false'
        }
      }

      const session: ActiveDragSession = {
        pointerId,
        id: panel.id,
        title: panel.title,
        startX,
        startY,
        active: false,
        stageRect: null,
        targets: [],
        lastX: startX,
        lastY: startY,
        dropMatch: null,
        frame: null,
        cleanup
      }

      sessionRef.current = session
      window.addEventListener('pointermove', handlePointerMove)
      window.addEventListener('pointerup', handlePointerUp)
      window.addEventListener('pointercancel', handlePointerCancel)
      window.addEventListener('blur', handleWindowBlur)
      window.addEventListener('keydown', handleKeyDown)
      window.addEventListener('contextmenu', handleContextMenu)
      document.addEventListener('visibilitychange', handleVisibilityChange)
    },
    [ghostRef, stageRef]
  )

  return {
    draggingPanel,
    dropMatch,
    startPanelDrag
  }
}
