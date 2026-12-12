import {
  ChatIcon,
  NewPanelIcon,
  PlusMinusSquareIcon,
  TerminalSquareIcon
} from '@renderer/components/icons'
import type { IconComponent } from '@renderer/components/icons'

export type PanelKind = 'primary-chat' | 'side-chat' | 'diff' | 'terminal' | 'new'

export interface PanelMeta {
  readonly kind: PanelKind
  readonly label: string
  readonly defaultTitle: string
  readonly icon: IconComponent
  // Whether at most one instance of this panel kind can exist in a Session.
  // 同一 Session 内是否只允许打开一个该类型面板。
  readonly singleton: boolean
  readonly closable: boolean
  readonly creatable: boolean
}

export const panelRegistry: ReadonlyArray<PanelMeta> = [
  {
    kind: 'primary-chat',
    label: 'Chat',
    defaultTitle: 'Chat',
    icon: ChatIcon,
    singleton: true,
    closable: false,
    creatable: false
  },
  {
    kind: 'new',
    label: 'New Panel',
    defaultTitle: 'New Panel',
    icon: NewPanelIcon,
    singleton: false,
    closable: true,
    creatable: false
  },
  {
    kind: 'side-chat',
    label: 'Side Chat',
    defaultTitle: 'Side Chat',
    icon: ChatIcon,
    singleton: false,
    closable: true,
    creatable: true
  },
  {
    kind: 'diff',
    label: 'Diff',
    defaultTitle: 'Diff',
    icon: PlusMinusSquareIcon,
    singleton: true,
    closable: true,
    creatable: true
  },
  {
    kind: 'terminal',
    label: 'Terminal',
    defaultTitle: 'Terminal',
    icon: TerminalSquareIcon,
    singleton: true,
    closable: true,
    creatable: true
  }
]

const registryByKind = new Map<PanelKind, PanelMeta>(
  panelRegistry.map((entry) => [entry.kind, entry])
)

export function getPanelMeta(kind: PanelKind): PanelMeta {
  return registryByKind.get(kind) ?? panelRegistry[0]
}
