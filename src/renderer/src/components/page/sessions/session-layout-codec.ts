import { createTilingPanel } from '@renderer/lib/tiling/layout'
import type { TilingNode } from '@renderer/lib/tiling/layout'
import { getPanelMeta } from './workbench-panel-registry'
import type { PanelKind } from './workbench-panel-registry'

export interface GridPanelParams {
  readonly kind: PanelKind
  readonly title: string
}

export interface SessionTilingState {
  readonly tree: TilingNode
  readonly panels: ReadonlyMap<string, GridPanelParams>
  readonly activeId: string
}

interface SerializedSessionLayout {
  readonly tree: TilingNode
  readonly panels: ReadonlyArray<readonly [string, GridPanelParams]>
}

export const PRIMARY_PANEL_ID = 'primary'

export function panelStreamId(sessionId: string, panelId: string): string {
  return `session-${sessionId}:${panelId}`
}

export function createDefaultSessionTiling(): SessionTilingState {
  const kind: PanelKind = 'primary-chat'
  return {
    tree: createTilingPanel(PRIMARY_PANEL_ID),
    panels: new Map([[PRIMARY_PANEL_ID, { kind, title: getPanelMeta(kind).defaultTitle }]]),
    activeId: PRIMARY_PANEL_ID
  }
}

export function serializeSessionLayout(state: SessionTilingState): string {
  const payload: SerializedSessionLayout = {
    tree: state.tree,
    panels: [...state.panels.entries()]
  }
  return JSON.stringify(payload)
}

function isTilingNode(value: unknown): value is TilingNode {
  if (typeof value !== 'object' || value === null || !('type' in value)) {
    return false
  }
  return value.type === 'panel' || value.type === 'split'
}

function isPanelEntry(value: unknown): value is readonly [string, GridPanelParams] {
  if (!Array.isArray(value) || value.length !== 2) {
    return false
  }
  const id: unknown = value.at(0)
  const params: unknown = value.at(1)
  return (
    typeof id === 'string' &&
    typeof params === 'object' &&
    params !== null &&
    'kind' in params &&
    'title' in params &&
    typeof params.kind === 'string' &&
    typeof params.title === 'string'
  )
}

export function deserializeSessionLayout(
  layoutJson: string,
  activePanelId: string
): SessionTilingState {
  try {
    const parsed: unknown = JSON.parse(layoutJson)
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      !('tree' in parsed) ||
      !('panels' in parsed) ||
      !isTilingNode(parsed.tree) ||
      !Array.isArray(parsed.panels) ||
      parsed.panels.length === 0
    ) {
      return createDefaultSessionTiling()
    }
    const validEntries = parsed.panels.filter(isPanelEntry)
    if (validEntries.length === 0) {
      return createDefaultSessionTiling()
    }
    const panels = new Map<string, GridPanelParams>(validEntries)
    if (!panels.has(PRIMARY_PANEL_ID)) {
      return createDefaultSessionTiling()
    }
    const activeId = panels.has(activePanelId) ? activePanelId : PRIMARY_PANEL_ID
    return {
      tree: parsed.tree,
      panels,
      activeId
    }
  } catch {
    return createDefaultSessionTiling()
  }
}
