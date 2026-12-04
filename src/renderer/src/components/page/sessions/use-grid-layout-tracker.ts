import type { DockviewApi } from 'dockview-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'

export interface GridLayoutSummary {
  readonly panelCount: number
  readonly topPanelIds: ReadonlySet<string>
  readonly topLeftPanelId: string | null
  readonly topRightPanelId: string | null
}

const emptySummary: GridLayoutSummary = {
  panelCount: 1,
  topPanelIds: new Set(['main']),
  topLeftPanelId: 'main',
  topRightPanelId: 'main'
}

function areSetsEqual(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) {
    return false
  }
  for (const item of a) {
    if (!b.has(item)) {
      return false
    }
  }
  return true
}

function isSameSummary(a: GridLayoutSummary, b: GridLayoutSummary): boolean {
  return (
    a.panelCount === b.panelCount &&
    a.topLeftPanelId === b.topLeftPanelId &&
    a.topRightPanelId === b.topRightPanelId &&
    areSetsEqual(a.topPanelIds, b.topPanelIds)
  )
}

function measureCornerPanels(stage: HTMLElement, panelCount: number): GridLayoutSummary {
  const nodes = stage.querySelectorAll<HTMLElement>('[data-grid-panel-id]')
  const visiblePanels: Array<{ readonly panelId: string; readonly rect: DOMRect }> = []
  let minTop = Number.POSITIVE_INFINITY

  for (const node of nodes) {
    const panelId = node.dataset.gridPanelId
    if (!panelId) {
      continue
    }
    const rect = node.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) {
      continue
    }
    visiblePanels.push({ panelId, rect })
    if (rect.top < minTop) {
      minTop = rect.top
    }
  }

  const topPanelIds = new Set<string>()
  let topLeftPanelId: string | null = null
  let topRightPanelId: string | null = null
  let minLeft = Number.POSITIVE_INFINITY
  let maxRight = Number.NEGATIVE_INFINITY

  for (const entry of visiblePanels) {
    if (Math.abs(entry.rect.top - minTop) <= 4) {
      topPanelIds.add(entry.panelId)
      if (entry.rect.left < minLeft) {
        minLeft = entry.rect.left
        topLeftPanelId = entry.panelId
      }
      if (entry.rect.right > maxRight) {
        maxRight = entry.rect.right
        topRightPanelId = entry.panelId
      }
    }
  }

  return {
    panelCount,
    topPanelIds,
    topLeftPanelId,
    topRightPanelId
  }
}

export interface UseGridLayoutTrackerResult {
  readonly summary: GridLayoutSummary
  readonly attachApi: (api: DockviewApi) => void
  readonly scheduleSync: () => void
}

export function useGridLayoutTracker(
  stageRef: RefObject<HTMLElement | null>
): UseGridLayoutTrackerResult {
  const [summary, setSummary] = useState<GridLayoutSummary>(emptySummary)
  const apiRef = useRef<DockviewApi | null>(null)
  const disposablesRef = useRef<Array<{ dispose(): void }>>([])
  const frameRef = useRef<number | null>(null)

  const runSync = useCallback((): void => {
    const api = apiRef.current
    const stage = stageRef.current
    if (!api || !stage) {
      return
    }
    const next = measureCornerPanels(stage, api.panels.length)
    setSummary((prev) => (isSameSummary(prev, next) ? prev : next))
  }, [stageRef])

  const scheduleSync = useCallback((): void => {
    if (frameRef.current !== null) {
      return
    }
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = null
      runSync()
    })
  }, [runSync])

  const attachApi = useCallback(
    (api: DockviewApi): void => {
      for (const disposable of disposablesRef.current) {
        disposable.dispose()
      }
      disposablesRef.current = []
      apiRef.current = api

      for (const group of api.groups) {
        group.header.hidden = true
      }

      disposablesRef.current = [
        api.onDidAddGroup((group) => {
          group.header.hidden = true
          scheduleSync()
        }),
        api.onDidAddPanel(() => {
          scheduleSync()
        }),
        api.onDidRemovePanel(() => {
          scheduleSync()
        }),
        api.onDidLayoutChange(() => {
          scheduleSync()
        })
      ]
      scheduleSync()
    },
    [scheduleSync]
  )

  useEffect(() => {
    return () => {
      for (const disposable of disposablesRef.current) {
        disposable.dispose()
      }
      disposablesRef.current = []
      if (frameRef.current !== null) {
        cancelAnimationFrame(frameRef.current)
        frameRef.current = null
      }
    }
  }, [])

  return {
    summary,
    attachApi,
    scheduleSync
  }
}
