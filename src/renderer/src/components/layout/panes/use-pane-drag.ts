import { TILING_PANEL_SELECTOR } from '@renderer/lib/tiling/dom-attributes'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react'
import { findGridDropTarget } from './pane-drop-zone'
import type { GridDropMatch, GridDropTarget, PaneDropZone } from './pane-drop-zone'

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

interface PaneDropPreview {
  readonly match: GridDropMatch
  readonly visible: boolean
}

export interface UsePaneDragResult {
  readonly draggingPanel: DraggingPanelInfo | null
  readonly dropPreview: PaneDropPreview | null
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
  targets: ReadonlyArray<GridDropTarget>
  lastX: number
  lastY: number
  dropMatch: GridDropMatch | null
  frame: number | null
  cleanup: () => void
  cancel: () => void
}

function collectDropTargets(
  stage: HTMLElement,
  sourcePanelId: string
): ReadonlyArray<GridDropTarget> {
  const nodes = stage.querySelectorAll<HTMLElement>(TILING_PANEL_SELECTOR)
  const targets: Array<GridDropTarget> = []
  for (const node of nodes) {
    const panelId = node.dataset.tilingPanelId
    if (!panelId || panelId === sourcePanelId) {
      continue
    }
    const rect = node.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) {
      continue
    }
    targets.push({
      panelId,
      rect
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

interface CreatePanelDragSessionOptions {
  readonly event: ReactPointerEvent<HTMLElement>
  readonly panel: { readonly id: string; readonly title: string }
  readonly stageRef: RefObject<HTMLElement | null>
  readonly ghostRef: RefObject<HTMLElement | null>
  readonly sessionRef: RefObject<ActiveDragSession | null>
  readonly onDropRef: RefObject<
    (sourcePanelId: string, targetPanelId: string, zone: PaneDropZone) => void
  >
  readonly setDraggingPanel: (value: DraggingPanelInfo | null) => void
  readonly setDropPreview: (
    value: PaneDropPreview | null | ((previous: PaneDropPreview | null) => PaneDropPreview | null)
  ) => void
}

function createPanelDragSession({
  event,
  panel,
  stageRef,
  ghostRef,
  sessionRef,
  onDropRef,
  setDraggingPanel,
  setDropPreview
}: CreatePanelDragSessionOptions): ActiveDragSession {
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
        setDropPreview(null)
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
      const targets = stage ? collectDropTargets(stage, current.id) : []
      if (!stage || targets.length === 0) {
        finish(false)
        return
      }

      current.active = true
      stage.dataset.paneDragging = 'true'
      current.targets = targets

      const initialMatch = findGridDropTarget(moveEvent.clientX, moveEvent.clientY, current.targets)
      current.dropMatch = initialMatch
      setDraggingPanel({
        id: current.id,
        title: current.title,
        initialX: moveEvent.clientX,
        initialY: moveEvent.clientY
      })
      if (initialMatch) {
        setDropPreview({ match: initialMatch, visible: true })
      }
      return
    }

    if (current.frame !== null) {
      return
    }

    current.frame = requestAnimationFrame(() => {
      current.frame = null
      positionGhost(ghostRef.current, current.lastX, current.lastY)
      const nextMatch = findGridDropTarget(current.lastX, current.lastY, current.targets)
      if (!isSameDropMatch(current.dropMatch, nextMatch)) {
        current.dropMatch = nextMatch
        // Keep the last geometry across a gap so the same overlay can slide into the next zone.
        // 跨越面板间隙时保留上一次几何区域，让高亮遮罩能平滑过渡到下一个放置区。
        setDropPreview((previous) =>
          nextMatch
            ? { match: nextMatch, visible: true }
            : previous && { ...previous, visible: false }
        )
      }
    })
  }

  const handlePointerUp = (upEvent: PointerEvent): void => {
    const current = sessionRef.current
    if (current?.pointerId !== upEvent.pointerId) {
      return
    }
    const stage = stageRef.current
    if (current.active && stage) {
      current.dropMatch = findGridDropTarget(
        upEvent.clientX,
        upEvent.clientY,
        collectDropTargets(stage, current.id)
      )
    }
    finish(true)
  }

  const handlePointerCancel = (cancelEvent: PointerEvent): void => {
    if (sessionRef.current?.pointerId === cancelEvent.pointerId) {
      finish(false)
    }
  }

  const cancel = (): void => {
    finish(false)
  }

  const handleKeyDown = (keyEvent: KeyboardEvent): void => {
    if (keyEvent.key === 'Escape') {
      finish(false)
    }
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
    window.removeEventListener('blur', cancel)
    window.removeEventListener('keydown', handleKeyDown)
    window.removeEventListener('contextmenu', cancel)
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
    targets: [],
    lastX: startX,
    lastY: startY,
    dropMatch: null,
    frame: null,
    cleanup,
    cancel
  }

  window.addEventListener('pointermove', handlePointerMove)
  window.addEventListener('pointerup', handlePointerUp)
  window.addEventListener('pointercancel', handlePointerCancel)
  window.addEventListener('blur', cancel)
  window.addEventListener('keydown', handleKeyDown)
  window.addEventListener('contextmenu', cancel)
  document.addEventListener('visibilitychange', handleVisibilityChange)

  return session
}

export function usePaneDrag({ stageRef, ghostRef, onDrop }: UsePaneDragOptions): UsePaneDragResult {
  const [draggingPanel, setDraggingPanel] = useState<DraggingPanelInfo | null>(null)
  const [dropPreview, setDropPreview] = useState<PaneDropPreview | null>(null)
  const sessionRef = useRef<ActiveDragSession | null>(null)
  const onDropRef = useRef(onDrop)

  useEffect(() => {
    onDropRef.current = onDrop
  }, [onDrop])

  useEffect(() => {
    return () => {
      sessionRef.current?.cancel()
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
      sessionRef.current = createPanelDragSession({
        event,
        panel,
        stageRef,
        ghostRef,
        sessionRef,
        onDropRef,
        setDraggingPanel,
        setDropPreview
      })
    },
    [ghostRef, stageRef]
  )

  return {
    draggingPanel,
    dropPreview,
    startPanelDrag
  }
}
