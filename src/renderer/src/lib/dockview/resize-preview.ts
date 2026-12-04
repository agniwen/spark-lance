import type { DockLayout, DockRect } from './layout'

const rectProperties = ['left', 'top', 'width', 'height'] as const

interface PreviewTarget {
  readonly element: HTMLElement
  readonly panelId: string | undefined
  readonly sashIndex: number
  readonly base: DockRect
  current: DockRect
}

function applyRect(target: PreviewTarget, rect: DockRect): void {
  for (const property of rectProperties) {
    if (target.current[property] !== rect[property]) {
      target.element.style[property] = `${rect[property]}px`
    }
  }
  target.current = rect
}

export function createDockResizePreview(surface: HTMLElement, layout: DockLayout) {
  const targets: Array<PreviewTarget> = []
  const elements = surface.querySelectorAll<HTMLElement>(
    ':scope > :is([data-grid-panel-id], [data-dock-sash-index])'
  )
  for (const element of elements) {
    const { gridPanelId: panelId, dockSashIndex } = element.dataset
    const sashIndex = Number(dockSashIndex)
    const rect = panelId ? layout.panels.get(panelId) : layout.sashes[sashIndex]?.rect
    if (rect) {
      targets.push({ element, panelId, sashIndex, base: rect, current: rect })
    }
  }
  return {
    update: (next: DockLayout): void => {
      for (const target of targets) {
        const rect = target.panelId
          ? next.panels.get(target.panelId)
          : next.sashes[target.sashIndex]?.rect
        if (rect) {
          applyRect(target, rect)
        }
      }
    },
    restore: (committed: DockLayout): void => {
      for (const target of targets) {
        const { element } = target
        if (element.parentElement !== surface) {
          continue
        }
        const rect =
          committed === layout
            ? target.base
            : target.panelId
              ? committed.panels.get(target.panelId)
              : committed.sashes[Number(element.dataset.dockSashIndex)]?.rect
        if (!rect) {
          continue
        }
        // React diffs against the committed style, not the imperatively previewed style.
        for (const property of rectProperties) {
          if (target.current[property] !== target.base[property]) {
            element.style[property] = `${rect[property]}px`
          }
        }
      }
    }
  }
}
