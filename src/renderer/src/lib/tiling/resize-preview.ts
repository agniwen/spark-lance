import { TILING_PREVIEW_TARGET_SELECTOR } from './dom-attributes'
import type { TilingLayout, TilingRect } from './layout'

const rectProperties = ['left', 'top', 'width', 'height'] as const

interface PreviewTarget {
  readonly element: HTMLElement
  readonly panelId: string | undefined
  readonly sashIndex: number
  readonly base: TilingRect
  current: TilingRect
}

function applyRect(target: PreviewTarget, rect: TilingRect): void {
  for (const property of rectProperties) {
    if (target.current[property] !== rect[property]) {
      target.element.style[property] = `${rect[property]}px`
    }
  }
  target.current = rect
}

export function createTilingResizePreview(surface: HTMLElement, layout: TilingLayout) {
  const targets: Array<PreviewTarget> = []
  const elements = surface.querySelectorAll<HTMLElement>(TILING_PREVIEW_TARGET_SELECTOR)
  for (const element of elements) {
    const { tilingPanelId: panelId, tilingSashIndex } = element.dataset
    const sashIndex = Number(tilingSashIndex)
    const rect = panelId ? layout.panels.get(panelId) : layout.sashes[sashIndex]?.rect
    if (rect) {
      targets.push({ element, panelId, sashIndex, base: rect, current: rect })
    }
  }
  return {
    update: (next: TilingLayout): void => {
      for (const target of targets) {
        const rect = target.panelId
          ? next.panels.get(target.panelId)
          : next.sashes[target.sashIndex]?.rect
        if (rect) {
          applyRect(target, rect)
        }
      }
    },
    restore: (committed: TilingLayout): void => {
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
              : committed.sashes[Number(element.dataset.tilingSashIndex)]?.rect
        if (!rect) {
          continue
        }
        // React diffs against the committed style, not the imperatively previewed style.
        // React 只会对比已提交的 style，不会感知命令式写入的预览样式，因此结束时需要手动还原。
        for (const property of rectProperties) {
          if (target.current[property] !== target.base[property]) {
            element.style[property] = `${rect[property]}px`
          }
        }
      }
    }
  }
}
