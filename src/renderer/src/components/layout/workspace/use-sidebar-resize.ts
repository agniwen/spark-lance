import { sidebarWidthAtom, sidebarWidthLimits } from '@renderer/state/workspace/sidebar-atoms'
import { useAtom } from 'jotai'
import { useEffect, useRef, useSyncExternalStore } from 'react'
import type { HTMLAttributes, KeyboardEvent, PointerEvent, RefObject } from 'react'

const desktopMinWidth = 210
const minimumWorkspaceWidth = 260

interface SidebarResize {
  width: number
  minWidth: number
  maxWidth: number
  resizeHandle: HTMLAttributes<HTMLDivElement>
}

interface SidebarDrag {
  pointerId: number
  target: HTMLDivElement
  startX: number
  startWidth: number
  pendingWidth: number
  frame: number | null
}

function subscribeToViewport(listener: () => void): () => void {
  window.addEventListener('resize', listener)
  return () => window.removeEventListener('resize', listener)
}

function getViewportWidth(): number {
  return Math.min(window.innerWidth, sidebarWidthLimits.max + minimumWorkspaceWidth)
}

function clearPreview(drag: SidebarDrag, shell: HTMLDivElement | null, width: number): void {
  if (drag.frame !== null) {
    cancelAnimationFrame(drag.frame)
  }
  shell?.style.removeProperty('--sidebar-preview-width')
  if (shell) {
    shell.dataset.sidebarResizing = 'false'
  }
  drag.target.setAttribute('aria-valuenow', String(width))
}

export function useSidebarResize(
  shellRef: RefObject<HTMLDivElement | null>,
  open: boolean
): SidebarResize {
  const viewportWidth = useSyncExternalStore(subscribeToViewport, getViewportWidth)
  const [preferredWidth, setPreferredWidth] = useAtom(sidebarWidthAtom)
  const drag = useRef<SidebarDrag | null>(null)

  const minWidth = Math.min(
    desktopMinWidth,
    Math.max(sidebarWidthLimits.min, Math.floor(viewportWidth / 3))
  )
  const maxWidth = Math.min(
    sidebarWidthLimits.max,
    Math.max(minWidth, viewportWidth - minimumWorkspaceWidth)
  )
  const clampWidth = (width: number): number => Math.min(maxWidth, Math.max(minWidth, width))
  const width = clampWidth(preferredWidth)

  useEffect(() => {
    return () => {
      const frame = drag.current?.frame
      if (typeof frame === 'number') {
        cancelAnimationFrame(frame)
      }
    }
  }, [])

  useEffect(() => {
    const active = drag.current
    if (open || !active) {
      return
    }

    drag.current = null
    clearPreview(active, shellRef.current, width)
    if (active.target.hasPointerCapture(active.pointerId)) {
      active.target.releasePointerCapture(active.pointerId)
    }
  }, [open, shellRef, width])

  function startResize(event: PointerEvent<HTMLDivElement>): void {
    const shell = shellRef.current
    if (!shell || !event.isPrimary || event.button !== 0 || drag.current) {
      return
    }

    const target = event.currentTarget
    target.setPointerCapture(event.pointerId)
    drag.current = {
      pointerId: event.pointerId,
      target,
      startX: event.clientX,
      startWidth: width,
      pendingWidth: width,
      frame: null
    }
    shell.dataset.sidebarResizing = 'true'
  }

  function resize(event: PointerEvent<HTMLDivElement>): void {
    const active = drag.current
    if (active?.pointerId !== event.pointerId) {
      return
    }

    const nextWidth = clampWidth(Math.round(active.startWidth + event.clientX - active.startX))
    if (nextWidth === active.pendingWidth) {
      return
    }

    active.pendingWidth = nextWidth
    if (active.frame !== null) {
      return
    }

    // Preview the width without rendering the route or writing the preference on every move.
    active.frame = requestAnimationFrame(() => {
      active.frame = null
      shellRef.current?.style.setProperty('--sidebar-preview-width', `${active.pendingWidth}px`)
      active.target.setAttribute('aria-valuenow', String(active.pendingWidth))
    })
  }

  function endResize(event: PointerEvent<HTMLDivElement>): void {
    const active = drag.current
    if (active?.pointerId !== event.pointerId) {
      return
    }

    const nextWidth = clampWidth(active.pendingWidth)
    drag.current = null
    if (nextWidth !== width) {
      setPreferredWidth(nextWidth)
    }
    clearPreview(active, shellRef.current, nextWidth)
  }

  function cancelResize(event: PointerEvent<HTMLDivElement>): void {
    const active = drag.current
    if (active?.pointerId !== event.pointerId) {
      return
    }

    drag.current = null
    clearPreview(active, shellRef.current, width)
  }

  function resizeWithKeyboard(event: KeyboardEvent<HTMLDivElement>): void {
    if (drag.current) {
      return
    }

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
    if (clampedWidth !== width) {
      setPreferredWidth(clampedWidth)
    }
  }

  return {
    width,
    minWidth,
    maxWidth,
    resizeHandle: {
      onPointerDown: startResize,
      onPointerMove: resize,
      onPointerUp: endResize,
      onPointerCancel: cancelResize,
      onLostPointerCapture: cancelResize,
      onKeyDown: resizeWithKeyboard,
      onDoubleClick: () => setPreferredWidth(sidebarWidthLimits.default)
    }
  }
}
