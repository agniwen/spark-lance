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
  readonly overlay: DropRect
}

const overlayOuterInset = 6
const overlaySplitGap = 3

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

  if (ny < 0.25) {
    return 'top'
  }
  if (ny > 0.75) {
    return 'bottom'
  }
  return nx < 0.5 ? 'left' : 'right'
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

function buildOverlayRect(targetRect: DropRect, stageRect: DropRect, zone: PaneDropZone): DropRect {
  const relLeft = targetRect.left - stageRect.left
  const relTop = targetRect.top - stageRect.top
  const halfWidth = targetRect.width / 2
  const halfHeight = targetRect.height / 2

  switch (zone) {
    case 'left':
      return {
        left: Math.round(relLeft + overlayOuterInset),
        top: Math.round(relTop + overlayOuterInset),
        width: Math.max(0, Math.round(halfWidth - overlayOuterInset - overlaySplitGap)),
        height: Math.max(0, Math.round(targetRect.height - overlayOuterInset * 2))
      }
    case 'right':
      return {
        left: Math.round(relLeft + halfWidth + overlaySplitGap),
        top: Math.round(relTop + overlayOuterInset),
        width: Math.max(0, Math.round(halfWidth - overlayOuterInset - overlaySplitGap)),
        height: Math.max(0, Math.round(targetRect.height - overlayOuterInset * 2))
      }
    case 'top':
      return {
        left: Math.round(relLeft + overlayOuterInset),
        top: Math.round(relTop + overlayOuterInset),
        width: Math.max(0, Math.round(targetRect.width - overlayOuterInset * 2)),
        height: Math.max(0, Math.round(halfHeight - overlayOuterInset - overlaySplitGap))
      }
    case 'bottom':
      return {
        left: Math.round(relLeft + overlayOuterInset),
        top: Math.round(relTop + halfHeight + overlaySplitGap),
        width: Math.max(0, Math.round(targetRect.width - overlayOuterInset * 2)),
        height: Math.max(0, Math.round(halfHeight - overlayOuterInset - overlaySplitGap))
      }
  }
}

export function findGridDropTarget(
  clientX: number,
  clientY: number,
  targets: ReadonlyArray<GridDropTarget>,
  stageRect: DropRect
): GridDropMatch | null {
  for (const target of targets) {
    const zone = computeDropZone(clientX, clientY, target.rect)
    if (zone) {
      return {
        targetPanelId: target.panelId,
        zone,
        overlay: buildOverlayRect(target.rect, stageRect, zone)
      }
    }
  }
  return null
}
