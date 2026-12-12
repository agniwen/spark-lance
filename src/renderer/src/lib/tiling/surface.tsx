import { memo, useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { Key, PointerEvent as ReactPointerEvent, ReactNode, RefObject } from 'react'
import { flushSync } from 'react-dom'
import { measureTilingLayout, resizeTilingLayout } from './layout'
import type { TilingAxis, TilingLayout, TilingSash, TilingViewport } from './layout'
import { createTilingResizePreview } from './resize-preview'

export function useTilingViewport(
  ref: RefObject<HTMLElement | null>
): Pick<TilingViewport, 'width' | 'height'> {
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
    // Commit panel bounds before the browser paints the resized surface with stale widths.
    // 在浏览器绘制新容器前同步更新面板尺寸，避免侧栏切换时闪过旧布局。
    const observer = new ResizeObserver(() => flushSync(sync))
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref])
  return size
}

function readPointerAxisCoord(pointer: MouseEvent, axis: TilingAxis): number {
  return axis === 'x' ? pointer.clientX : pointer.clientY
}

function startSashResizeGesture({
  event,
  sash,
  onPreviewResize,
  onFinishResize
}: {
  readonly event: ReactPointerEvent<HTMLDivElement>
  readonly sash: TilingSash
  readonly onPreviewResize: (sash: TilingSash, size: number) => void
  readonly onFinishResize: (sash: TilingSash, size?: number) => void
}): () => void {
  const { pointerId, currentTarget: handle } = event
  const start = readPointerAxisCoord(event.nativeEvent, sash.axis)
  let latest = start
  let previewedSize: number | undefined
  let frame: number | null = null

  const move = (pointer: PointerEvent): void => {
    if (pointer.pointerId !== pointerId) {
      return
    }
    latest = readPointerAxisCoord(pointer, sash.axis)
    if (frame === null) {
      frame = requestAnimationFrame(() => {
        frame = null
        previewedSize = sash.size + latest - start
        onPreviewResize(sash, previewedSize)
      })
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
    // Release pointer capture explicitly in case the gesture was aborted via blur or unmount.
    // 在失焦或卸载等异常中断场景下显式释放指针捕获，避免残留锁定。
    if (handle.hasPointerCapture(pointerId)) {
      handle.releasePointerCapture(pointerId)
    }
  }

  const end = (size?: number): void => {
    stop()
    onFinishResize(sash, size)
  }

  const release = (pointer: PointerEvent): void => {
    if (pointer.pointerId === pointerId) {
      end(sash.size + readPointerAxisCoord(pointer, sash.axis) - start)
    }
  }

  const cancel = (pointer: PointerEvent): void => {
    if (pointer.pointerId === pointerId) {
      interrupt()
    }
  }

  const interrupt = (): void => end(previewedSize)

  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', release)
  window.addEventListener('pointercancel', cancel)
  window.addEventListener('blur', interrupt)
  handle.focus({ preventScroll: true })
  handle.setPointerCapture(pointerId)
  event.preventDefault()

  return stop
}

interface TilingSashHandleProps {
  readonly sash: TilingSash
  readonly index: number
  readonly onResize: (sash: TilingSash, size: number) => void
  readonly onPreviewResize: (sash: TilingSash, size: number) => void
  readonly onFinishResize: (sash: TilingSash, size?: number) => void
}

const TilingSashHandle = memo(function TilingSashHandle({
  sash,
  index,
  onResize,
  onPreviewResize,
  onFinishResize
}: TilingSashHandleProps): React.JSX.Element {
  const stopGesture = useRef<(() => void) | null>(null)
  const isHorizontalAxis = sash.axis === 'x'
  const disabled = sash.max - sash.min < 0.01

  useLayoutEffect(() => () => stopGesture.current?.(), [])

  return (
    <div
      aria-disabled={disabled}
      aria-label={isHorizontalAxis ? 'Resize panel width' : 'Resize panel height'}
      aria-orientation={isHorizontalAxis ? 'vertical' : 'horizontal'}
      aria-valuemax={Math.round(sash.max)}
      aria-valuemin={Math.round(sash.min)}
      aria-valuenow={Math.round(sash.size)}
      className="tiling-sash"
      data-axis={sash.axis}
      data-tiling-sash-index={index}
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
            stopGesture.current = null
            onFinishResize(sash)
          }
          onResize(sash, next)
        }
      }}
      onPointerDown={(event) => {
        if (disabled || !event.isPrimary || event.button !== 0 || stopGesture.current) {
          return
        }
        const stop = startSashResizeGesture({
          event,
          sash,
          onPreviewResize,
          onFinishResize: (targetSash, size) => {
            stopGesture.current = null
            onFinishResize(targetSash, size)
          }
        })
        stopGesture.current = stop
      }}
      role="separator"
      style={sash.rect}
      tabIndex={disabled ? -1 : 0}
    />
  )
})

interface TilingSurfaceProps {
  readonly surfaceRef: RefObject<HTMLDivElement | null>
  readonly panelOrder: ReadonlyArray<string>
  readonly layout: TilingLayout
  readonly onResize: (sash: TilingSash, size: number) => void
  readonly onActivate: (id: string) => void
  readonly renderPanel: (id: string) => ReactNode
  readonly children?: ReactNode
}

function sashKey(sash: TilingSash): Key {
  return `sash:${sash.path.join('.')}:${sash.axis}:${sash.index}`
}

export function TilingSurface({
  surfaceRef,
  panelOrder,
  layout,
  onResize,
  onActivate,
  renderPanel,
  children
}: TilingSurfaceProps): React.JSX.Element {
  const preview = useRef<ReturnType<typeof createTilingResizePreview> | null>(null)
  const committed = useRef({ layout, onResize })
  const clearPreview = useCallback((baseLayout: TilingLayout): void => {
    preview.current?.restore(baseLayout)
    preview.current = null
  }, [])

  useLayoutEffect(() => {
    if (committed.current.layout !== layout) {
      clearPreview(layout)
    }
    committed.current = { layout, onResize }
  }, [clearPreview, layout, onResize])

  const previewResize = useCallback(
    (sash: TilingSash, size: number): void => {
      const surface = surfaceRef.current
      if (!surface) {
        return
      }
      const { layout: base } = committed.current
      const tree = resizeTilingLayout(base, sash, size)
      if (tree === base.root && !preview.current) {
        return
      }
      preview.current ??= createTilingResizePreview(surface, base)
      preview.current.update(tree === base.root ? base : measureTilingLayout(tree, base.viewport))
    },
    [surfaceRef]
  )

  const finishResize = useCallback(
    (sash: TilingSash, size?: number): void => {
      clearPreview(committed.current.layout)
      // Commit synchronously before the browser can paint the unmodified base layout again.
      // 在浏览器重绘未修改的基准布局前同步提交状态，避免松手瞬间出现闪烁。
      if (size !== undefined) {
        flushSync(() => committed.current.onResize(sash, size))
      }
    },
    [clearPreview]
  )

  return (
    <div ref={surfaceRef} className="tiling-surface">
      {panelOrder.map((id) => (
        <div
          key={`panel:${id}`}
          className="tiling-panel"
          data-tiling-panel-id={id}
          onFocus={() => onActivate(id)}
          onPointerDownCapture={() => onActivate(id)}
          style={layout.panels.get(id)}
        >
          {renderPanel(id)}
        </div>
      ))}
      {layout.sashes.map((sash, index) => (
        <TilingSashHandle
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
