import { sidebarWidthAtom, sidebarWidthLimits } from '@renderer/state/workspace/sidebar-atoms'
import { useAtom } from 'jotai'
import { useSyncExternalStore } from 'react'
import type { HTMLAttributes, RefObject } from 'react'
import { clampPaneSize, computeSplitBounds } from '../panes/pane-bounds'
import { usePaneResize } from '../panes/use-pane-resize'

const desktopMinWidth = 210
const minimumWorkspaceWidth = 260

interface SidebarResize {
  width: number
  minWidth: number
  maxWidth: number
  resizeHandle: HTMLAttributes<HTMLDivElement>
}

function subscribeToViewport(listener: () => void): () => void {
  window.addEventListener('resize', listener)
  return () => window.removeEventListener('resize', listener)
}

function getViewportWidth(): number {
  return Math.min(window.innerWidth, sidebarWidthLimits.max + minimumWorkspaceWidth)
}

export function useSidebarResize(
  shellRef: RefObject<HTMLDivElement | null>,
  open: boolean
): SidebarResize {
  const viewportWidth = useSyncExternalStore(subscribeToViewport, getViewportWidth)
  const [preferredWidth, setPreferredWidth] = useAtom(sidebarWidthAtom)

  const bounds = computeSplitBounds({
    containerSize: viewportWidth,
    preferredMin: desktopMinWidth,
    absoluteMin: sidebarWidthLimits.min,
    max: sidebarWidthLimits.max,
    minSibling: minimumWorkspaceWidth
  })
  const width = clampPaneSize(preferredWidth, bounds.min, bounds.max)

  const resizeHandle = usePaneResize({
    containerRef: shellRef,
    cssVar: '--sidebar-preview-width',
    orientation: 'vertical',
    enabled: open,
    size: width,
    minSize: bounds.min,
    maxSize: bounds.max,
    defaultSize: sidebarWidthLimits.default,
    onCommit: setPreferredWidth
  })

  return {
    width,
    minWidth: bounds.min,
    maxWidth: bounds.max,
    resizeHandle
  }
}
