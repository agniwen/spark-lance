import { useCallback, useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react'

const DRAG_THRESHOLD_PX = 4
const EDGE_SCROLL_ZONE_PX = 28
const EDGE_SCROLL_BASE_PX = 4
const EDGE_SCROLL_MAX_EXTRA_PX = 8

interface TabDragSession {
  readonly pointerId: number
  readonly id: string
  readonly element: HTMLElement
  readonly startClientX: number
  readonly startScrollLeft: number
  readonly startOffsetLeft: number
  active: boolean
  lastClientX: number
  frame: number | null
  cancel: () => void
}

export interface UseTerminalTabDragOptions {
  readonly listRef: RefObject<HTMLDivElement | null>
  readonly tabCount: number
  readonly onReorder: (sourceId: string, targetId: string) => void
}

export interface UseTerminalTabDragResult {
  readonly draggingId: string | null
  readonly startTabDrag: (event: ReactPointerEvent<HTMLElement>, tabId: string) => void
}

function autoScrollEdge(list: HTMLElement, clientX: number): boolean {
  const rect = list.getBoundingClientRect()
  if (clientX < rect.left + EDGE_SCROLL_ZONE_PX && list.scrollLeft > 0) {
    const ratio = Math.min(1, (rect.left + EDGE_SCROLL_ZONE_PX - clientX) / EDGE_SCROLL_ZONE_PX)
    list.scrollLeft -= Math.ceil(EDGE_SCROLL_BASE_PX + ratio * EDGE_SCROLL_MAX_EXTRA_PX)
    return list.scrollLeft > 0
  }
  const maxScrollLeft = list.scrollWidth - list.clientWidth
  if (clientX > rect.right - EDGE_SCROLL_ZONE_PX && list.scrollLeft < maxScrollLeft) {
    const ratio = Math.min(1, (clientX - (rect.right - EDGE_SCROLL_ZONE_PX)) / EDGE_SCROLL_ZONE_PX)
    list.scrollLeft += Math.ceil(EDGE_SCROLL_BASE_PX + ratio * EDGE_SCROLL_MAX_EXTRA_PX)
    return list.scrollLeft < maxScrollLeft
  }
  return false
}

function findCrossedSibling(
  list: HTMLElement,
  sourceId: string,
  draggedElement: HTMLElement
): string | null {
  const draggedRect = draggedElement.getBoundingClientRect()
  const draggedCenterX = draggedRect.left + draggedRect.width / 2
  const items = [...list.querySelectorAll<HTMLElement>('[data-terminal-tab-id]')]
  const sourceIndex = items.findIndex((item) => item.dataset.terminalTabId === sourceId)
  if (sourceIndex === -1) {
    return null
  }

  for (const [index, item] of items.entries()) {
    const targetId = item.dataset.terminalTabId
    if (!targetId || targetId === sourceId) {
      continue
    }
    const rect = item.getBoundingClientRect()
    const midpoint = rect.left + rect.width / 2
    if (index > sourceIndex && draggedCenterX > midpoint) {
      return targetId
    }
    if (index < sourceIndex && draggedCenterX < midpoint) {
      return targetId
    }
  }
  return null
}

function createTabDragSession({
  event,
  tabId,
  listRef,
  sessionRef,
  onReorderRef,
  setDraggingId
}: {
  readonly event: ReactPointerEvent<HTMLElement>
  readonly tabId: string
  readonly listRef: RefObject<HTMLDivElement | null>
  readonly sessionRef: RefObject<TabDragSession | null>
  readonly onReorderRef: RefObject<(sourceId: string, targetId: string) => void>
  readonly setDraggingId: (id: string | null) => void
}): TabDragSession | null {
  const list = listRef.current
  if (!list) {
    return null
  }

  const element = event.currentTarget
  const pointerId = event.pointerId
  const startClientX = event.clientX
  const startScrollLeft = list.scrollLeft
  const startOffsetLeft = element.offsetLeft

  const cleanup = (session: TabDragSession): void => {
    if (session.frame !== null) {
      cancelAnimationFrame(session.frame)
      session.frame = null
    }
    window.removeEventListener('pointermove', handlePointerMove)
    window.removeEventListener('pointerup', handlePointerUp)
    window.removeEventListener('pointercancel', handlePointerCancel)
    window.removeEventListener('blur', cancel)
    window.removeEventListener('keydown', handleKeyDown)
    element.style.removeProperty('transform')
    if (element.hasPointerCapture(pointerId)) {
      element.releasePointerCapture(pointerId)
    }
    setDraggingId(null)
  }

  const cancel = (): void => {
    const current = sessionRef.current
    if (!current) {
      return
    }
    sessionRef.current = null
    cleanup(current)
  }

  const stepFrame = (): void => {
    const current = sessionRef.current
    const container = listRef.current
    if (!current || !container) {
      return
    }
    current.frame = null

    const shouldContinueScroll = autoScrollEdge(container, current.lastClientX)
    // Lock Y axis to 0 and compensate for both container scroll and DOM index swaps.
    // 锁定 Y 轴为 0，并同时补偿容器滚动偏移与 DOM 换位带来的 offsetLeft 变化。
    const offsetX =
      current.lastClientX -
      current.startClientX +
      (container.scrollLeft - current.startScrollLeft) -
      (current.element.offsetLeft - current.startOffsetLeft)
    current.element.style.transform = `translate3d(${Math.round(offsetX)}px, 0, 0)`

    const crossedId = findCrossedSibling(container, current.id, current.element)
    if (crossedId) {
      onReorderRef.current(current.id, crossedId)
    }

    if (shouldContinueScroll) {
      current.frame = requestAnimationFrame(stepFrame)
    }
  }

  const handlePointerMove = (moveEvent: PointerEvent): void => {
    const current = sessionRef.current
    if (current?.pointerId !== moveEvent.pointerId) {
      return
    }
    current.lastClientX = moveEvent.clientX

    if (!current.active) {
      if (Math.abs(moveEvent.clientX - current.startClientX) < DRAG_THRESHOLD_PX) {
        return
      }
      current.active = true
      setDraggingId(current.id)
      current.element.setPointerCapture(current.pointerId)
    }

    if (current.frame === null) {
      current.frame = requestAnimationFrame(stepFrame)
    }
  }

  const handlePointerUp = (upEvent: PointerEvent): void => {
    if (sessionRef.current?.pointerId === upEvent.pointerId) {
      cancel()
    }
  }

  const handlePointerCancel = (cancelEvent: PointerEvent): void => {
    if (sessionRef.current?.pointerId === cancelEvent.pointerId) {
      cancel()
    }
  }

  const handleKeyDown = (keyEvent: KeyboardEvent): void => {
    if (keyEvent.key === 'Escape') {
      cancel()
    }
  }

  const session: TabDragSession = {
    pointerId,
    id: tabId,
    element,
    startClientX,
    startScrollLeft,
    startOffsetLeft,
    active: false,
    lastClientX: startClientX,
    frame: null,
    cancel
  }

  window.addEventListener('pointermove', handlePointerMove)
  window.addEventListener('pointerup', handlePointerUp)
  window.addEventListener('pointercancel', handlePointerCancel)
  window.addEventListener('blur', cancel)
  window.addEventListener('keydown', handleKeyDown)

  return session
}

export function useTerminalTabDrag({
  listRef,
  tabCount,
  onReorder
}: UseTerminalTabDragOptions): UseTerminalTabDragResult {
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const sessionRef = useRef<TabDragSession | null>(null)
  const onReorderRef = useRef(onReorder)

  useEffect(() => {
    onReorderRef.current = onReorder
  }, [onReorder])

  useEffect(() => {
    return () => {
      sessionRef.current?.cancel()
    }
  }, [])

  const startTabDrag = useCallback(
    (event: ReactPointerEvent<HTMLElement>, tabId: string): void => {
      if (tabCount <= 1 || !event.isPrimary || event.button !== 0 || sessionRef.current) {
        return
      }
      sessionRef.current = createTabDragSession({
        event,
        tabId,
        listRef,
        sessionRef,
        onReorderRef,
        setDraggingId
      })
    },
    [listRef, tabCount]
  )

  return { draggingId, startTabDrag }
}
