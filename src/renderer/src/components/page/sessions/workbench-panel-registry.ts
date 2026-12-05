import { ChatCircleIcon } from '@phosphor-icons/react/dist/csr/ChatCircle'
import { ChatCircleTextIcon } from '@phosphor-icons/react/dist/csr/ChatCircleText'
import { GitDiffIcon } from '@phosphor-icons/react/dist/csr/GitDiff'
import { TerminalWindowIcon } from '@phosphor-icons/react/dist/csr/TerminalWindow'
import type { Icon } from '@phosphor-icons/react/dist/lib/types'

export type PanelKind = 'primary-chat' | 'side-chat' | 'diff' | 'terminal'

export interface PanelMeta {
  readonly kind: PanelKind
  readonly label: string
  readonly defaultTitle: string
  readonly icon: Icon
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
    label: 'Primary Chat',
    defaultTitle: 'Primary Chat',
    icon: ChatCircleIcon,
    singleton: true,
    closable: false,
    creatable: false
  },
  {
    kind: 'side-chat',
    label: 'Side Chat',
    defaultTitle: 'Side Chat',
    icon: ChatCircleTextIcon,
    singleton: false,
    closable: true,
    creatable: true
  },
  {
    kind: 'diff',
    label: 'Diff',
    defaultTitle: 'Diff',
    icon: GitDiffIcon,
    singleton: true,
    closable: true,
    creatable: true
  },
  {
    kind: 'terminal',
    label: 'Terminal',
    defaultTitle: 'Terminal',
    icon: TerminalWindowIcon,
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
