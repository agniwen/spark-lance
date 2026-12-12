import type { ShortcutId } from '@renderer/lib/shortcuts'
import { shortcutsAtom } from '@renderer/state/workspace/shortcut-atoms'
import { useHotkeys } from '@tanstack/react-hotkeys'
import { useAtomValue } from 'jotai'

export function useWorkspaceHotkey(id: ShortcutId, onTrigger: () => void, enabled = true) {
  const keys = useAtomValue(shortcutsAtom)[id]
  useHotkeys(
    keys.map((hotkey) => ({
      hotkey,
      callback: (event: KeyboardEvent) => {
        if (!event.repeat && !event.isComposing && event.keyCode !== 229) {
          onTrigger()
        }
      },
      options: { requireReset: true }
    })),
    { enabled, ignoreInputs: false, preventDefault: true }
  )
  return keys
}
