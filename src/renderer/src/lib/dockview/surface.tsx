import { memo, useLayoutEffect, useRef, useState } from 'react'
import type { Key, ReactNode, RefObject } from 'react'
import type { DockRect, DockSash, DockViewport } from './layout'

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
  readonly onResize: (sash: DockSash, size: number) => void
}

const DockSashHandle = memo(function DockSashHandle({
  sash,
  onResize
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
        let frame: number | null = null
        const resize = (at: number): void => onResize(sash, sash.size + at - start)
        const move = (pointer: PointerEvent): void => {
          if (pointer.pointerId !== pointerId) {
            return
          }
          latest = positionOf(pointer)
          if (frame === null) {
            frame = requestAnimationFrame(() => {
              frame = null
              resize(latest)
            })
          }
        }
        const release = (pointer: PointerEvent): void => {
          if (pointer.pointerId === pointerId) {
            stop()
            resize(positionOf(pointer))
          }
        }
        const cancel = (pointer: PointerEvent): void => {
          if (pointer.pointerId === pointerId) {
            stop()
          }
        }
        const stop = (): void => {
          if (frame !== null) {
            cancelAnimationFrame(frame)
          }
          window.removeEventListener('pointermove', move)
          window.removeEventListener('pointerup', release)
          window.removeEventListener('pointercancel', cancel)
          window.removeEventListener('blur', stop)
          if (handle.hasPointerCapture(pointerId)) {
            handle.releasePointerCapture(pointerId)
          }
          stopGesture.current = null
        }
        stopGesture.current = stop
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', release)
        window.addEventListener('pointercancel', cancel)
        window.addEventListener('blur', stop)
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
  readonly panels: ReadonlyMap<string, DockRect>
  readonly sashes: ReadonlyArray<DockSash>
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
  panels,
  sashes,
  onResize,
  onActivate,
  renderPanel,
  children
}: DockSurfaceProps): React.JSX.Element {
  return (
    <div ref={surfaceRef} className="spark-gridview">
      {panelOrder.map((id) => (
        <div
          key={`panel:${id}`}
          className="dockview-panel"
          data-grid-panel-id={id}
          onFocus={() => onActivate(id)}
          onPointerDownCapture={() => onActivate(id)}
          style={panels.get(id)}
        >
          {renderPanel(id)}
        </div>
      ))}
      {sashes.map((sash) => (
        <DockSashHandle key={sashKey(sash)} sash={sash} onResize={onResize} />
      ))}
      {children}
    </div>
  )
}
