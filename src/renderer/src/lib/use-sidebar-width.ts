import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { HTMLAttributes, KeyboardEvent, PointerEvent } from 'react'

const defaultWidth = 260
const desktopMinWidth = 210
const desktopMaxWidth = 400
const compactMinWidth = 136
const minimumWorkspaceWidth = 260
const widthStorageKey = 'spark-lance:sidebar-width'

interface SidebarWidth {
  width: number
  minWidth: number
  maxWidth: number
  resizing: boolean
  resizeHandle: HTMLAttributes<HTMLDivElement>
}

function readWidth(): number {
  const width = Number(window.localStorage.getItem(widthStorageKey))
  return Number.isInteger(width) && width >= compactMinWidth && width <= desktopMaxWidth
    ? width
    : defaultWidth
}

function subscribeToViewport(listener: () => void): () => void {
  window.addEventListener('resize', listener)
  return () => window.removeEventListener('resize', listener)
}

function getViewportWidth(): number {
  return window.innerWidth
}

export function useSidebarWidth(): SidebarWidth {
  const viewportWidth = useSyncExternalStore(subscribeToViewport, getViewportWidth)
  const [preferredWidth, setPreferredWidth] = useState(readWidth)
  const [resizing, setResizing] = useState(false)
  const drag = useRef<{ pointerId: number; x: number; width: number; lastWidth: number } | null>(
    null
  )

  const minWidth = Math.min(
    desktopMinWidth,
    Math.max(compactMinWidth, Math.floor(viewportWidth / 3))
  )
  const maxWidth = Math.min(
    desktopMaxWidth,
    Math.max(minWidth, viewportWidth - minimumWorkspaceWidth)
  )
  const clampWidth = (width: number): number => Math.min(maxWidth, Math.max(minWidth, width))
  const width = clampWidth(preferredWidth)

  useEffect(() => {
    if (!resizing) window.localStorage.setItem(widthStorageKey, String(preferredWidth))
  }, [preferredWidth, resizing])

  function startResize(event: PointerEvent<HTMLDivElement>): void {
    if (!event.isPrimary || event.button !== 0 || drag.current) return

    drag.current = { pointerId: event.pointerId, x: event.clientX, width, lastWidth: width }
    event.currentTarget.setPointerCapture(event.pointerId)
    setResizing(true)
  }

  function resize(event: PointerEvent<HTMLDivElement>): void {
    const start = drag.current
    if (start?.pointerId !== event.pointerId) return

    const nextWidth = clampWidth(Math.round(start.width + event.clientX - start.x))
    if (nextWidth === start.lastWidth) return

    start.lastWidth = nextWidth
    setPreferredWidth(nextWidth)
  }

  function endResize(event: PointerEvent<HTMLDivElement>): void {
    if (drag.current?.pointerId !== event.pointerId) return

    drag.current = null
    setResizing(false)
  }

  function resizeWithKeyboard(event: KeyboardEvent<HTMLDivElement>): void {
    let nextWidth: number

    switch (event.key) {
      case 'ArrowLeft':
        nextWidth = width - 8
        break
      case 'ArrowRight':
        nextWidth = width + 8
        break
      case 'Home':
        nextWidth = minWidth
        break
      case 'End':
        nextWidth = maxWidth
        break
      default:
        return
    }

    event.preventDefault()
    const clampedWidth = clampWidth(nextWidth)
    if (clampedWidth !== width) setPreferredWidth(clampedWidth)
  }

  return {
    width,
    minWidth,
    maxWidth,
    resizing,
    resizeHandle: {
      onPointerDown: startResize,
      onPointerMove: resize,
      onPointerUp: endResize,
      onPointerCancel: endResize,
      onLostPointerCapture: endResize,
      onKeyDown: resizeWithKeyboard,
      onDoubleClick: () => setPreferredWidth(defaultWidth)
    }
  }
}
