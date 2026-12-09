import {
  ChatIcon,
  ChatTextIcon,
  PlusMinusSquareIcon,
  TerminalSquareIcon
} from '@wonder-design/icons-react'
import type { WonderIcon } from '@wonder-design/icons-react'

export type PanelKind = 'primary-chat' | 'side-chat' | 'diff' | 'terminal'

export interface PanelMeta {
  readonly kind: PanelKind
  readonly label: string
  readonly defaultTitle: string
  readonly icon: WonderIcon
  // Whether at most one instance of this panel kind can exist in a Session.
  // 同一 Session 内是否只允许打开一个该类型面板。
  readonly singleton: boolean
  readonly closable: boolean
  // Whether this panel appears in the "+ Add panel" menu.
  // 是否显示在“添加面板”菜单中。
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
    kind: 'side-chat',
    label: 'Side Chat',
    defaultTitle: 'Side Chat',
    icon: ChatTextIcon,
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
