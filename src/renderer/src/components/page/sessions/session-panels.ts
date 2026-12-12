import { chooseAddPanelDirection } from '@renderer/components/layout/panes/pane-drop-zone'
import { addTilingPanel, measureTilingLayout } from '@renderer/lib/tiling/layout'
import type { TilingViewport } from '@renderer/lib/tiling/layout'
import type { SessionTilingState } from './session-layout-codec'
import { getPanelMeta, panelRegistry } from './workbench-panel-registry'
import type { PanelKind } from './workbench-panel-registry'

export function panelChoices(panels: SessionTilingState['panels'], isScratch: boolean) {
  const open = new Set(Array.from(panels.values(), (panel) => panel.kind))
  return panelRegistry.filter(
    (panel) =>
      panel.creatable &&
      !(panel.singleton && open.has(panel.kind)) &&
      !(isScratch && panel.kind === 'diff')
  )
}

export function addSessionPanel(
  state: SessionTilingState,
  id: string,
  requested: PanelKind,
  isScratch: boolean,
  bounds: TilingViewport
): SessionTilingState {
  const choices = panelChoices(state.panels, isScratch)
  const meta =
    requested === 'new'
      ? choices.length === 1
        ? choices[0]
        : getPanelMeta('new')
      : choices.find((choice) => choice.kind === requested)
  const rect = measureTilingLayout(state.tree, bounds).panels.get(state.activeId)
  if (!meta || !rect) {
    return state
  }
  const direction = chooseAddPanelDirection(
    rect.width,
    rect.height,
    bounds.minWidth + bounds.gap / 2,
    bounds.minHeight + bounds.gap / 2
  )
  const tree = addTilingPanel(
    state.tree,
    id,
    state.activeId,
    direction === 'below' ? 'bottom' : 'right',
    bounds
  )
  if (tree === state.tree) {
    return state
  }
  return {
    tree,
    activeId: id,
    panels: new Map(state.panels).set(id, { kind: meta.kind, title: meta.defaultTitle })
  }
}

export function chooseSessionPanel(
  state: SessionTilingState,
  id: string,
  kind: PanelKind,
  isScratch: boolean
): SessionTilingState {
  if (state.panels.get(id)?.kind !== 'new') {
    return state
  }
  // Another picker may have taken a singleton since this one opened.
  const choice = panelChoices(state.panels, isScratch).find((panel) => panel.kind === kind)
  if (!choice) {
    return state
  }
  return {
    ...state,
    activeId: id,
    panels: new Map(state.panels).set(id, { kind, title: choice.defaultTitle })
  }
}
