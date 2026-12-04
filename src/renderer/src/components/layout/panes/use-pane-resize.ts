import { useEffect, useRef } from 'react'
import type { HTMLAttributes, KeyboardEvent, PointerEvent, RefObject } from 'react'
import { clampPaneSize } from './pane-bounds'

export interface PaneResizeBounds {
  readonly size: number
  readonly minSize: number
  readonly maxSize: number
  readonly defaultSize: number
  readonly available?: number
  readonly toAriaValue?: (px: number) => number
}

export interface UsePaneResizeOptions {
  readonly containerRef: RefObject<HTMLElement | null>
  readonly cssVar: string
  readonly orientation: 'vertical' | 'horizontal'
  readonly invert?: boolean
  readonly enabled: boolean
  readonly size: number
  readonly minSize: number
  readonly maxSize: number
  readonly defaultSize: number
  readonly step?: number
  readonly measure?: () => PaneResizeBounds
  readonly onCommit: (nextSize: number, bounds: PaneResizeBounds) => void
  readonly onFrame?: (previewSize: number) => void
}

interface PaneDrag {
  readonly pointerId: number
  readonly target: HTMLDivElement
  readonly startPointer: number
  readonly startSize: number
  readonly bounds: PaneResizeBounds
  pendingSize: number
  frame: number | null
}

function readPointerCoord(
  event: PointerEvent<HTMLDivElement>,
  orientation: 'vertical' | 'horizontal'
): number {
  return orientation === 'vertical' ? event.clientX : event.clientY
}

function formatAriaValue(bounds: PaneResizeBounds, size: number): string {
  return String(bounds.toAriaValue ? bounds.toAriaValue(size) : size)
}

function clearPreview(
  drag: PaneDrag,
  container: HTMLElement | null,
  cssVar: string,
  size: number
): void {
  if (drag.frame !== null) {
    cancelAnimationFrame(drag.frame)
  }
  container?.style.removeProperty(cssVar)
  if (container) {
    container.dataset.paneResizing = 'false'
  }
  drag.target.setAttribute('aria-valuenow', formatAriaValue(drag.bounds, size))
}

export function usePaneResize(options: UsePaneResizeOptions): HTMLAttributes<HTMLDivElement> {
  const {
    containerRef,
    cssVar,
    orientation,
    invert = false,
    enabled,
    size,
    minSize,
    maxSize,
    defaultSize,
    step = 8,
    measure,
    onCommit,
    onFrame
  } = options
  const drag = useRef<PaneDrag | null>(null)
  const onFrameRef = useRef(onFrame)

  useEffect(() => {
    onFrameRef.current = onFrame
  }, [onFrame])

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
    if (enabled || !active) {
      return
    }

    drag.current = null
    clearPreview(active, containerRef.current, cssVar, active.startSize)
    if (active.target.hasPointerCapture(active.pointerId)) {
      active.target.releasePointerCapture(active.pointerId)
    }
  }, [containerRef, cssVar, enabled])

  function resolveBounds(): PaneResizeBounds {
    return measure ? measure() : { size, minSize, maxSize, defaultSize }
  }

  function startResize(event: PointerEvent<HTMLDivElement>): void {
    const container = containerRef.current
    if (!enabled || !container || !event.isPrimary || event.button !== 0 || drag.current) {
      return
    }

    const bounds = resolveBounds()
    const target = event.currentTarget
    target.setPointerCapture(event.pointerId)
    drag.current = {
      pointerId: event.pointerId,
      target,
      startPointer: readPointerCoord(event, orientation),
      startSize: bounds.size,
      bounds,
      pendingSize: bounds.size,
      frame: null
    }
    container.dataset.paneResizing = 'true'
  }

  function resize(event: PointerEvent<HTMLDivElement>): void {
    const active = drag.current
    if (active?.pointerId !== event.pointerId) {
      return
    }

    const rawDelta = readPointerCoord(event, orientation) - active.startPointer
    const delta = invert ? -rawDelta : rawDelta
    const nextSize = clampPaneSize(
      Math.round(active.startSize + delta),
      active.bounds.minSize,
      active.bounds.maxSize
    )
    if (nextSize === active.pendingSize) {
      return
    }

    active.pendingSize = nextSize
    if (active.frame !== null) {
      return
    }

    // Preview via a CSS variable and rAF so dragging never triggers React re-renders.
    active.frame = requestAnimationFrame(() => {
      active.frame = null
      containerRef.current?.style.setProperty(cssVar, `${active.pendingSize}px`)
      active.target.setAttribute(
        'aria-valuenow',
        formatAriaValue(active.bounds, active.pendingSize)
      )
      onFrameRef.current?.(active.pendingSize)
    })
  }

  function endResize(event: PointerEvent<HTMLDivElement>): void {
    const active = drag.current
    if (active?.pointerId !== event.pointerId) {
      return
    }

    const nextSize = clampPaneSize(active.pendingSize, active.bounds.minSize, active.bounds.maxSize)
    drag.current = null
    if (nextSize !== active.startSize) {
      onCommit(nextSize, active.bounds)
    }
    clearPreview(active, containerRef.current, cssVar, nextSize)
  }

  function cancelResize(event: PointerEvent<HTMLDivElement>): void {
    const active = drag.current
    if (active?.pointerId !== event.pointerId) {
      return
    }

    drag.current = null
    clearPreview(active, containerRef.current, cssVar, active.startSize)
  }

  function resizeWithKeyboard(event: KeyboardEvent<HTMLDivElement>): void {
    if (!enabled || drag.current) {
      return
    }

    const bounds = resolveBounds()
    const decreaseKey = orientation === 'vertical' ? 'ArrowLeft' : 'ArrowUp'
    const increaseKey = orientation === 'vertical' ? 'ArrowRight' : 'ArrowDown'
    const deltaStep = invert ? -step : step
    let nextSize: number

    switch (event.key) {
      case decreaseKey:
        nextSize = bounds.size - deltaStep
        break
      case increaseKey:
        nextSize = bounds.size + deltaStep
        break
      case 'Home':
        nextSize = bounds.minSize
        break
      case 'End':
        nextSize = bounds.maxSize
        break
      default:
        return
    }

    event.preventDefault()
    const clampedSize = clampPaneSize(nextSize, bounds.minSize, bounds.maxSize)
    if (clampedSize !== bounds.size) {
      onCommit(clampedSize, bounds)
    }
  }

  function resetToDefault(): void {
    if (!enabled) {
      return
    }
    const bounds = resolveBounds()
    const clampedDefault = clampPaneSize(bounds.defaultSize, bounds.minSize, bounds.maxSize)
    if (clampedDefault !== bounds.size) {
      onCommit(clampedDefault, bounds)
    }
  }

  return {
    onPointerDown: startResize,
    onPointerMove: resize,
    onPointerUp: endResize,
    onPointerCancel: cancelResize,
    onLostPointerCapture: cancelResize,
    onKeyDown: resizeWithKeyboard,
    onDoubleClick: resetToDefault
  }
}
