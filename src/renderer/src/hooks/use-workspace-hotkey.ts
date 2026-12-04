import { useHotkey } from '@tanstack/react-hotkeys'
import type { RegisterableHotkey } from '@tanstack/react-hotkeys'

export function useWorkspaceHotkey(
  hotkey: RegisterableHotkey,
  onTrigger: () => void,
  enabled = true
): void {
  useHotkey(
    hotkey,
    (event) => {
      if (event.repeat || event.isComposing) {
        return
      }
      onTrigger()
    },
    {
      enabled,
      ignoreInputs: false,
      preventDefault: true,
      requireReset: true
    }
  )
}
