import { WorkspaceSidebarLink } from '@renderer/components/layout/workspace/workspace-sidebar-link'
import { WorkspaceSidebarContent } from '@renderer/components/layout/workspace/workspace-sidebar-portal'
import { Button } from '@renderer/components/ui/button'
import { ScrollArea } from '@renderer/components/ui/scroll-area'
import { Field, FieldLabel } from '@renderer/components/ui/field'
import { Switch } from '@renderer/components/ui/switch'
import { sidebarOpenAtom } from '@renderer/state/workspace/sidebar-atoms'
import { Link } from '@tanstack/react-router'
import { useAtom } from 'jotai'
import { ArrowLeftIcon } from '@phosphor-icons/react/dist/csr/ArrowLeft'
import { GearIcon } from '@phosphor-icons/react/dist/csr/Gear'

export function SettingsPage(): React.JSX.Element {
  const [sidebarOpen, setSidebarOpen] = useAtom(sidebarOpenAtom)

  return (
    <>
      <WorkspaceSidebarContent>
        <nav className="workspace-navigation" aria-label="Settings">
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

      <ScrollArea className="min-h-0" scrollFade>
        <section
          aria-labelledby="settings-title"
          className="mx-auto grid w-full max-w-2xl content-start gap-6 px-6 pt-4 pb-8"
        >
          <Button className="justify-self-start" render={<Link to="/" />} size="sm" variant="ghost">
            <ArrowLeftIcon aria-hidden="true" data-icon="inline-start" />
            Back to workspace
          </Button>

          <h1 className="text-lg font-semibold" id="settings-title">
            Settings
          </h1>

          <Field className="flex-row items-center justify-between gap-4">
            <FieldLabel>Show sidebar</FieldLabel>
            <Switch checked={sidebarOpen} onCheckedChange={setSidebarOpen} />
          </Field>
        </section>
      </ScrollArea>
    </>
  )
}
