import { memo, useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { Key, ReactNode, RefObject } from 'react'
import { flushSync } from 'react-dom'
import { measureDock, resizeDock } from './layout'
import type { DockLayout, DockSash, DockViewport } from './layout'
import { createDockResizePreview } from './resize-preview'

export function useDockViewport(
  ref: RefObject<HTMLElement | null>
): Pick<DockViewport, 'width' | 'height'> {
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) {
      return
    }
    const sync = (): void => {
      const { width, height } = element.getBoundingClientRect()
      setSize((current) =>
        current.width === width && current.height === height ? current : { width, height }
      )
    }
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref])
  return size
}

interface DockSashHandleProps {
  readonly sash: DockSash
  readonly index: number
  readonly onResize: (sash: DockSash, size: number) => void
  readonly onPreviewResize: (sash: DockSash, size: number) => void
  readonly onFinishResize: (sash: DockSash, size?: number) => void
}

const DockSashHandle = memo(function DockSashHandle({
  sash,
  index,
  onResize,
  onPreviewResize,
  onFinishResize
}: DockSashHandleProps): React.JSX.Element {
  const stopGesture = useRef<(() => void) | null>(null)
  const isHorizontalAxis = sash.axis === 'x'
  const disabled = sash.max - sash.min < 0.01
  const positionOf = (pointer: MouseEvent): number =>
    isHorizontalAxis ? pointer.clientX : pointer.clientY

  useLayoutEffect(() => () => stopGesture.current?.(), [])

  return (
    <div
      aria-disabled={disabled}
      aria-label={isHorizontalAxis ? 'Resize panel width' : 'Resize panel height'}
      aria-orientation={isHorizontalAxis ? 'vertical' : 'horizontal'}
      aria-valuemax={Math.round(sash.max)}
      aria-valuemin={Math.round(sash.min)}
      aria-valuenow={Math.round(sash.size)}
      className="dockview-sash"
      data-axis={sash.axis}
      data-dock-sash-index={index}
      onKeyDown={(event) => {
        const decrease = isHorizontalAxis ? 'ArrowLeft' : 'ArrowUp'
        const increase = isHorizontalAxis ? 'ArrowRight' : 'ArrowDown'
        const step = event.shiftKey ? 32 : 8
        let next: number | undefined
        if (event.key === decrease) {
          next = sash.size - step
        } else if (event.key === increase) {
          next = sash.size + step
        } else if (event.key === 'Home') {
          next = sash.min
        } else if (event.key === 'End') {
          next = sash.max
        }
        if (!disabled && next !== undefined) {
          event.preventDefault()
          if (stopGesture.current) {
            stopGesture.current()
            onFinishResize(sash)
          }
          onResize(sash, next)
        }
      }}
      onPointerDown={(event) => {
        if (disabled || !event.isPrimary || event.button !== 0 || stopGesture.current) {
          return
        }
        const pointerId = event.pointerId
        const handle = event.currentTarget
        const start = positionOf(event.nativeEvent)
        let latest = start
        let previewedSize: number | undefined
        let frame: number | null = null
        const move = (pointer: PointerEvent): void => {
          if (pointer.pointerId !== pointerId) {
            return
          }
          latest = positionOf(pointer)
          if (frame === null) {
            frame = requestAnimationFrame(() => {
              frame = null
              previewedSize = sash.size + latest - start
              onPreviewResize(sash, previewedSize)
            })
          }
        }
        const release = (pointer: PointerEvent): void => {
          if (pointer.pointerId === pointerId) {
            end(sash.size + positionOf(pointer) - start)
          }
        }
        const cancel = (pointer: PointerEvent): void => {
          if (pointer.pointerId === pointerId) {
            interrupt()
          }
        }
        const stop = (): void => {
          if (frame !== null) {
            cancelAnimationFrame(frame)
          }
          window.removeEventListener('pointermove', move)
          window.removeEventListener('pointerup', release)
          window.removeEventListener('pointercancel', cancel)
          window.removeEventListener('blur', interrupt)
          if (handle.hasPointerCapture(pointerId)) {
            handle.releasePointerCapture(pointerId)
          }
          stopGesture.current = null
        }
        const end = (size?: number): void => {
          stop()
          onFinishResize(sash, size)
        }
        const interrupt = (): void => end(previewedSize)
        stopGesture.current = stop
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', release)
        window.addEventListener('pointercancel', cancel)
        window.addEventListener('blur', interrupt)
        handle.focus({ preventScroll: true })
        handle.setPointerCapture(pointerId)
        event.preventDefault()
      }}
      role="separator"
      style={sash.rect}
      tabIndex={disabled ? -1 : 0}
    />
  )
})

interface DockSurfaceProps {
  readonly surfaceRef: RefObject<HTMLDivElement | null>
  readonly panelOrder: ReadonlyArray<string>
  readonly layout: DockLayout
  readonly onResize: (sash: DockSash, size: number) => void
  readonly onActivate: (id: string) => void
  readonly renderPanel: (id: string) => ReactNode
  readonly children?: ReactNode
}

function sashKey(sash: DockSash): Key {
  return `sash:${sash.path.join('.')}:${sash.axis}:${sash.index}`
}

export function DockSurface({
  surfaceRef,
  panelOrder,
  layout,
  onResize,
  onActivate,
  renderPanel,
  children
}: DockSurfaceProps): React.JSX.Element {
  const preview = useRef<ReturnType<typeof createDockResizePreview> | null>(null)
  const committed = useRef({ layout, onResize })
  const clearPreview = useCallback((layout: DockLayout): void => {
    preview.current?.restore(layout)
    preview.current = null
  }, [])

  useLayoutEffect(() => {
    if (committed.current.layout !== layout) {
      clearPreview(layout)
    }
    committed.current = { layout, onResize }
  }, [clearPreview, layout, onResize])

  const previewResize = useCallback(
    (sash: DockSash, size: number): void => {
      const surface = surfaceRef.current
      if (!surface) {
        return
      }
      const { layout: base } = committed.current
      const tree = resizeDock(base, sash, size)
      if (tree === base.root && !preview.current) {
        return
      }
      preview.current ??= createDockResizePreview(surface, base)
      preview.current.update(tree === base.root ? base : measureDock(tree, base.viewport))
    },
    [surfaceRef]
  )

  const finishResize = useCallback(
    (sash: DockSash, size?: number): void => {
      clearPreview(committed.current.layout)
      // Commit before the browser can paint the unmodified base again.
      if (size !== undefined) {
        flushSync(() => committed.current.onResize(sash, size))
      }
    },
    [clearPreview]
  )

  return (
    <div ref={surfaceRef} className="spark-gridview">
      {panelOrder.map((id) => (
        <div
          key={`panel:${id}`}
          className="dockview-panel"
          data-grid-panel-id={id}
          onFocus={() => onActivate(id)}
          onPointerDownCapture={() => onActivate(id)}
          style={layout.panels.get(id)}
        >
          {renderPanel(id)}
        </div>
      ))}
      {layout.sashes.map((sash, index) => (
        <DockSashHandle
          key={sashKey(sash)}
          sash={sash}
          index={index}
          onResize={onResize}
          onPreviewResize={previewResize}
          onFinishResize={finishResize}
        />
      ))}
      {children}
    </div>
  )
}
