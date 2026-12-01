import type { RegisterableHotkey } from '@tanstack/react-hotkeys'

export const shortcuts = {
  toggleSidebar: {
    hotkey: 'Mod+B',
    label: 'Toggle sidebar'
  },
  submitMessage: {
    hotkey: 'Mod+Enter',
    label: 'Send message'
  }
} as const satisfies Record<string, { hotkey: RegisterableHotkey; label: string }>

export type ShortcutId = keyof typeof shortcuts
