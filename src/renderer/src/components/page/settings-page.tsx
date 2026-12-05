import { WorkspaceSidebarLink } from '@renderer/components/layout/workspace/workspace-sidebar-link'
import { WorkspaceSidebarContent } from '@renderer/components/layout/workspace/workspace-sidebar-portal'
import { SettingsGroup, SettingsItem } from '@renderer/components/page/settings/settings-card'
import { ScrollArea } from '@renderer/components/ui/scroll-area'
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue
} from '@renderer/components/ui/select'
import { Switch } from '@renderer/components/ui/switch'
import { shortcuts } from '@renderer/lib/shortcuts'
import { lastSessionIdAtom } from '@renderer/state/workspace/session-ui-store'
import { submitWithModEnterAtom, themeAtom } from '@renderer/state/workspace/settings-atoms'
import type { ThemePreference } from '@renderer/state/workspace/settings-atoms'
import { useFormatForDisplay } from '@tanstack/react-hotkeys'
import { useAtom, useAtomValue } from 'jotai'
import { ArrowLeftIcon } from '@phosphor-icons/react/dist/csr/ArrowLeft'
import { GearIcon } from '@phosphor-icons/react/dist/csr/Gear'

const themeItems: Array<{ value: ThemePreference; label: string }> = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' }
]

export function SettingsPage(): React.JSX.Element {
  const [theme, setTheme] = useAtom(themeAtom)
  const [submitWithModEnter, setSubmitWithModEnter] = useAtom(submitWithModEnterAtom)
  const lastSessionId = useAtomValue(lastSessionIdAtom)
  const formatForDisplay = useFormatForDisplay()
  const submitShortcutLabel = formatForDisplay(shortcuts.submitMessage.hotkey, {
    parts: true
  }).join(' + ')
  const submitShortcutInline = formatForDisplay(shortcuts.submitMessage.hotkey)

  return (
    <>
      <WorkspaceSidebarContent>
        <nav className="workspace-navigation" aria-label="Settings">
          {lastSessionId ? (
            <WorkspaceSidebarLink
              icon={ArrowLeftIcon}
              params={{ sessionId: lastSessionId }}
              to="/sessions/$sessionId"
            >
              Back to workspace
            </WorkspaceSidebarLink>
          ) : (
            <WorkspaceSidebarLink icon={ArrowLeftIcon} to="/">
              Back to workspace
            </WorkspaceSidebarLink>
          )}
          <ScrollArea className="min-h-0 flex-1" scrollFade>
            <div>
              <p className="workspace-navigation-label">Settings</p>
              <WorkspaceSidebarLink to="/settings" icon={GearIcon}>
                General
              </WorkspaceSidebarLink>
            </div>
          </ScrollArea>
        </nav>
      </WorkspaceSidebarContent>

      <div className="settings-shell">
        <div className="settings-surface">
          <div className="settings-drag-region" aria-hidden="true" />
          <ScrollArea className="min-h-0" scrollFade>
            <section
              aria-labelledby="settings-title"
              className="mx-auto grid w-full max-w-2xl content-start gap-6 px-6 pt-2 pb-10"
            >
              <h1 className="text-lg font-semibold" id="settings-title">
                General
              </h1>

              <SettingsGroup title="Appearance">
                <SettingsItem
                  label="Theme"
                  description="Choose light, dark, or match your system appearance."
                >
                  <Select
                    items={themeItems}
                    value={theme}
                    onValueChange={(value) => {
                      if (value !== null) {
                        setTheme(value)
                      }
                    }}
                  >
                    <SelectTrigger aria-label="Theme" className="w-36" size="sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectPopup>
                      <SelectItem value="system">System</SelectItem>
                      <SelectItem value="light">Light</SelectItem>
                      <SelectItem value="dark">Dark</SelectItem>
                    </SelectPopup>
                  </Select>
                </SettingsItem>
              </SettingsGroup>

              <SettingsGroup title="Chat">
                <SettingsItem
                  clickable
                  label={`Submit with ${submitShortcutLabel}`}
                  description={`When on, ${submitShortcutInline} sends and Enter inserts a new line. When off, Enter sends and ${submitShortcutInline} inserts a new line.`}
                >
                  <Switch checked={submitWithModEnter} onCheckedChange={setSubmitWithModEnter} />
                </SettingsItem>
              </SettingsGroup>
              <p className="text-muted-foreground text-xs">Interface font: MiSans by Xiaomi.</p>
            </section>
          </ScrollArea>
        </div>
      </div>
    </>
  )
}
