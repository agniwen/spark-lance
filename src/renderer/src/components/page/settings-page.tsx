import {
  AgentIcon,
  ArchiveIcon,
  ArrowLeftIcon,
  ChevronRightIcon,
  KeyboardIcon,
  SettingsIcon
} from '@renderer/components/icons'
import { WorkspaceSidebarLink } from '@renderer/components/layout/workspace/workspace-sidebar-link'
import { WorkspaceSidebarContent } from '@renderer/components/layout/workspace/workspace-sidebar-portal'
import { SettingsContent } from '@renderer/components/page/settings/settings-content'
import { ArchivedSettings } from '@renderer/components/page/settings/archived-settings'
import { ShortcutsSettings } from '@renderer/components/page/settings/shortcuts-settings'
import { ProvidersSettings } from '@renderer/components/page/settings/providers-settings'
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
import { sameKeys } from '@renderer/lib/shortcuts'
import { shortcutsAtom, shortcutDefaultsAtom } from '@renderer/state/workspace/shortcut-atoms'
import { lastSessionIdAtom } from '@renderer/state/workspace/session-ui-store'
import {
  followUpBehaviorAtom,
  submitWithModEnterAtom,
  themeAtom
} from '@renderer/state/workspace/settings-atoms'
import type { ThemePreference } from '@renderer/state/workspace/settings-atoms'
import { useFormatForDisplay } from '@tanstack/react-hotkeys'
import { Link, useSearch } from '@tanstack/react-router'
import { useAtom, useAtomValue } from 'jotai'

const themeItems: Array<{ value: ThemePreference; label: string }> = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' }
]

const followUpItems = [
  { value: 'queue' as const, label: 'Queue' },
  { value: 'steer' as const, label: 'Steer' }
]

export function SettingsPage(): React.JSX.Element {
  const search = useSearch({ from: '/_workspace/settings' })
  const activeTab = search.tab ?? 'general'
  const [behavior, setBehavior] = useAtom(followUpBehaviorAtom)
  const [theme, setTheme] = useAtom(themeAtom)
  const [submitWithModEnter, setSubmitWithModEnter] = useAtom(submitWithModEnterAtom)
  const lastSessionId = useAtomValue(lastSessionIdAtom)
  const formatForDisplay = useFormatForDisplay()
  const bindings = useAtomValue(shortcutsAtom)
  const defaults = useAtomValue(shortcutDefaultsAtom)
  const customSubmit =
    !sameKeys(bindings.submitAlternate, defaults.submitAlternate) ||
    !sameKeys(bindings.submitMessage, defaults.submitMessage) ||
    !sameKeys(bindings.insertLineBreak, defaults.insertLineBreak)
  const submitShortcutLabel = formatForDisplay('Mod+Enter', {
    parts: true
  }).join(' + ')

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
          <ScrollArea
            aria-label="Settings navigation"
            className="min-h-0 flex-1"
            role="group"
            scrollFade
          >
            <div className="grid gap-0.5">
              <p className="workspace-navigation-label">Settings</p>
              <WorkspaceSidebarLink
                active={activeTab === 'general'}
                icon={SettingsIcon}
                search={{ tab: 'general' }}
                to="/settings"
              >
                General
              </WorkspaceSidebarLink>
              <WorkspaceSidebarLink
                active={activeTab === 'shortcuts'}
                icon={KeyboardIcon}
                search={{ tab: 'shortcuts' }}
                to="/settings"
              >
                Keyboard shortcuts
              </WorkspaceSidebarLink>
              <WorkspaceSidebarLink
                active={activeTab === 'providers'}
                icon={AgentIcon}
                search={{ tab: 'providers' }}
                to="/settings"
              >
                Providers
              </WorkspaceSidebarLink>
              <WorkspaceSidebarLink
                active={activeTab === 'archived'}
                icon={ArchiveIcon}
                search={{ tab: 'archived' }}
                to="/settings"
              >
                Archived
              </WorkspaceSidebarLink>
            </div>
          </ScrollArea>
        </nav>
      </WorkspaceSidebarContent>

      <div className="settings-shell">
        <div className="settings-surface">
          <SettingsContent archived={activeTab === 'archived'}>
            {activeTab === 'shortcuts' ? (
              <ShortcutsSettings />
            ) : activeTab === 'providers' ? (
              <ProvidersSettings />
            ) : activeTab === 'archived' ? (
              <ArchivedSettings />
            ) : (
              <>
                <h1 className="text-lg font-semibold" id="settings-title">
                  General
                </h1>

                <SettingsGroup title="Appearance">
                  <SettingsItem label="Theme">
                    <Select
                      items={themeItems}
                      value={theme}
                      onValueChange={(value) => {
                        if (value !== null) {
                          void setTheme(value)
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
                  <SettingsItem label="Send while agent is replying">
                    <Select
                      items={followUpItems}
                      value={behavior}
                      onValueChange={(value) => {
                        if (value !== null) {
                          void setBehavior(value)
                        }
                      }}
                    >
                      <SelectTrigger
                        aria-label="Send while agent is replying"
                        className="w-36"
                        size="sm"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectPopup>
                        {followUpItems.map(({ value, label }) => (
                          <SelectItem key={value} value={value}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectPopup>
                    </Select>
                  </SettingsItem>
                  {customSubmit ? (
                    <Link
                      to="/settings"
                      search={{ tab: 'shortcuts' }}
                      className="flex min-h-14 items-center justify-between gap-4 px-4 py-3.5 text-sm hover:bg-accent/50"
                    >
                      <span className="shrink-0 font-medium">Send message</span>
                      <span className="ms-auto truncate text-muted-foreground">
                        {bindings.submitMessage.map((key) => formatForDisplay(key)).join(', ') ||
                          'Unassigned'}
                      </span>
                      <ChevronRightIcon
                        aria-hidden="true"
                        className="size-3.5 shrink-0 text-muted-foreground"
                      />
                    </Link>
                  ) : (
                    <SettingsItem clickable label={`Submit with ${submitShortcutLabel}`}>
                      <Switch
                        checked={submitWithModEnter}
                        onCheckedChange={(value) => void setSubmitWithModEnter(value)}
                      />
                    </SettingsItem>
                  )}
                </SettingsGroup>
              </>
            )}
          </SettingsContent>
        </div>
      </div>
    </>
  )
}
