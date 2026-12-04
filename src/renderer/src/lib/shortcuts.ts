import type { RegisterableHotkey } from '@tanstack/react-hotkeys'

export const shortcuts = {
  toggleSidebar: {
    hotkey: 'Mod+B',
    label: 'Toggle sidebar'
  },
  toggleSidePanel: {
    hotkey: 'Mod+Alt+B',
    label: 'Toggle side panel'
  },
  submitMessage: {
    hotkey: 'Mod+Enter',
    label: 'Send message'
  }
} as const satisfies Record<string, { hotkey: RegisterableHotkey; label: string }>

export type ShortcutId = keyof typeof shortcuts
