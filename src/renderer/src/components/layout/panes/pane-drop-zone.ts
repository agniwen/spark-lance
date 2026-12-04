export type PaneDropZone = 'left' | 'right' | 'top' | 'bottom'
export type AddPanelDirection = 'right' | 'below'

export interface DropRect {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

export interface GridDropTarget {
  readonly panelId: string
  readonly rect: DropRect
}

export interface GridDropMatch {
  readonly targetPanelId: string
  readonly zone: PaneDropZone
}

const overlayOuterInset = 3
const overlaySplitInset = 3
const edgeActivationRatio = 0.2

export function computeDropPreview(rect: DropRect, zone: PaneDropZone): DropRect {
  const splitsWidth = zone === 'left' || zone === 'right'
  const halfWidth = rect.width / 2
  const halfHeight = rect.height / 2
  return {
    left: rect.left + (zone === 'right' ? halfWidth + overlaySplitInset : overlayOuterInset),
    top: rect.top + (zone === 'bottom' ? halfHeight + overlaySplitInset : overlayOuterInset),
    width: Math.max(
      0,
      splitsWidth
        ? halfWidth - overlayOuterInset - overlaySplitInset
        : rect.width - overlayOuterInset * 2
    ),
    height: Math.max(
      0,
      splitsWidth
        ? rect.height - overlayOuterInset * 2
        : halfHeight - overlayOuterInset - overlaySplitInset
    )
  }
}

export function computeDropZone(
  clientX: number,
  clientY: number,
  rect: DropRect
): PaneDropZone | null {
  if (rect.width <= 0 || rect.height <= 0) {
    return null
  }

  if (
    clientX < rect.left ||
    clientX > rect.left + rect.width ||
    clientY < rect.top ||
    clientY > rect.top + rect.height
  ) {
    return null
  }

  const nx = (clientX - rect.left) / rect.width
  const ny = (clientY - rect.top) / rect.height
  const horizontal = nx < 0.5 ? 'left' : 'right'
  const vertical = ny < 0.5 ? 'top' : 'bottom'
  const xEdge = Math.min(nx, 1 - nx)
  const yEdge = Math.min(ny, 1 - ny)

  if (Math.min(xEdge, yEdge) < edgeActivationRatio) {
    return xEdge <= yEdge ? horizontal : vertical
  }

  // With no center/tab drop, use the stronger direction from the visual center.
  const dx = Math.abs(nx - 0.5) * rect.width
  const dy = Math.abs(ny - 0.5) * rect.height
  return dx >= dy ? horizontal : vertical
}

export function chooseAddPanelDirection(
  activeWidth: number,
  activeHeight: number,
  minWidth: number,
  minHeight: number
): AddPanelDirection {
  if (activeWidth < minWidth * 2 && activeHeight >= minHeight * 2) {
    return 'below'
  }
  return 'right'
}

export function findGridDropTarget(
  clientX: number,
  clientY: number,
  targets: ReadonlyArray<GridDropTarget>
): GridDropMatch | null {
  for (const target of targets) {
    const zone = computeDropZone(clientX, clientY, target.rect)
    if (zone) {
      return { targetPanelId: target.panelId, zone }
    }
  }
  return null
}
