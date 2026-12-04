import { ChatCircleTextIcon } from '@phosphor-icons/react/dist/csr/ChatCircleText'
import type { Icon } from '@phosphor-icons/react/dist/lib/types'

export type PanelKind = 'side-chat'

export interface PanelMeta {
  readonly kind: PanelKind
  readonly label: string
  readonly defaultTitle: string
  readonly icon: Icon
}

export const panelRegistry: ReadonlyArray<PanelMeta> = [
  {
    kind: 'side-chat',
    label: 'Side Chat',
    defaultTitle: 'New session',
    icon: ChatCircleTextIcon
  }
]

const registryByKind = new Map<PanelKind, PanelMeta>(
  panelRegistry.map((entry) => [entry.kind, entry])
)

export function getPanelMeta(kind: PanelKind): PanelMeta {
  return registryByKind.get(kind) ?? panelRegistry[0]
}
