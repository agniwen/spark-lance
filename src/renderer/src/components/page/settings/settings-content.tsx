import {
  BracesIcon,
  FolderIcon,
  RefreshIcon,
  ResetIcon,
  WarningIcon
} from '@renderer/components/icons'
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle
} from '@renderer/components/ui/alert-dialog'
import { Button, buttonVariants } from '@renderer/components/ui/button'
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from '@renderer/components/ui/menu'
import { ScrollArea } from '@renderer/components/ui/scroll-area'
import { toastManager } from '@renderer/components/ui/toast'
import { useDialogState } from '@renderer/hooks/use-dialog-state'
import { client } from '@renderer/lib/orpc'
import {
  acceptSettings,
  settingsAtom,
  settingsBlockedAtom
} from '@renderer/state/workspace/settings-atoms'
import { useAtomValue } from 'jotai'
import type { ReactNode } from 'react'

type Action = Parameters<typeof client.settings.action>[0]['action']
type Confirmation = {
  action: 'reset' | 'restore' | 'approve'
  revision: number
  title: string
  description: string
  label: string
}

export function SettingsContent({
  children,
  archived
}: {
  children: ReactNode
  archived: boolean
}) {
  const settings = useAtomValue(settingsAtom)
  const blocked = useAtomValue(settingsBlockedAtom)
  const dialog = useDialogState<Confirmation>()
  const { revision, error, review, source, warning } = settings
  async function run(action: Action, expected = revision) {
    try {
      acceptSettings(await client.settings.action({ action, revision: expected }))
      if (action === 'reset' || action === 'restore') {
        toastManager.success('Settings restored', {
          description: 'A copy of the previous file was saved in the settings folder.'
        })
      }
      if (action === 'approve') {
        toastManager.success('Provider changes applied')
      }
    } catch (error_) {
      toastManager.error('Could not update settings', {
        description: error_ instanceof Error ? error_.message : 'Try again.'
      })
    }
  }

  return (
    <>
      <div className="flex items-center pe-2">
        <div aria-hidden="true" className="settings-drag-region flex-1 self-stretch" />
        <Menu>
          <MenuTrigger
            aria-label="Settings file"
            title="Settings file"
            className={buttonVariants({
              size: 'icon-xs',
              variant: 'ghost',
              className: 'text-muted-foreground'
            })}
          >
            <BracesIcon aria-hidden="true" />
          </MenuTrigger>
          <MenuPopup align="end" keepMounted>
            <MenuItem onSelect={() => void run('folder')}>
              <FolderIcon />
              Open Settings Folder
            </MenuItem>
            <MenuItem onSelect={() => void run('reload')}>
              <RefreshIcon />
              Reload Settings
            </MenuItem>
            <MenuSeparator />
            <MenuItem
              onSelect={() =>
                dialog.show({
                  action: 'reset',
                  revision,
                  title: 'Restore default settings?',
                  description:
                    'This resets appearance, chat, shortcuts and providers. A copy of settings.json will be saved first. Your projects and conversations will stay in place.',
                  label: 'Restore defaults'
                })
              }
            >
              <ResetIcon />
              Restore Defaults
            </MenuItem>
          </MenuPopup>
        </Menu>
      </div>
      <ScrollArea aria-label="Settings content" className="min-h-0" role="group" scrollFade>
        <section
          aria-labelledby="settings-title"
          className="mx-auto grid w-full max-w-2xl content-start gap-6 px-6 pt-2 pb-10"
        >
          {blocked || warning ? (
            <div
              role="alert"
              className="flex min-w-0 items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-sm"
            >
              <WarningIcon
                aria-hidden="true"
                className="mt-0.5 shrink-0 text-amber-700 dark:text-amber-400"
              />
              <div className="grid min-w-0 gap-1">
                <p className="font-medium">
                  {review
                    ? 'Review external provider changes'
                    : error
                      ? 'Could not load settings.json'
                      : 'Settings file warning'}
                </p>
                <p className="select-text wrap-anywhere text-xs text-muted-foreground">
                  {review
                    ? 'Check the command, arguments and environment for ' +
                      review +
                      ' in settings.json before applying changes.'
                    : (error ?? warning)}
                </p>
                {blocked ? (
                  <p className="text-xs text-muted-foreground">
                    {source === 'last-good'
                      ? 'Using your last valid settings.'
                      : 'Using default settings.'}{' '}
                    Saving is paused.
                  </p>
                ) : null}
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button variant="outline" size="xs" onClick={() => void run('open')}>
                    Open Settings JSON
                  </Button>
                  {blocked && source === 'last-good' ? (
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={() =>
                        dialog.show({
                          action: 'restore',
                          revision,
                          title: 'Restore last valid settings?',
                          description:
                            'A copy of the current file will be saved before replacing it with the last valid settings.',
                          label: 'Restore settings'
                        })
                      }
                    >
                      Restore Last Valid
                    </Button>
                  ) : null}
                  {review ? (
                    <Button
                      size="xs"
                      onClick={() =>
                        dialog.show({
                          action: 'approve',
                          revision,
                          title: 'Trust these provider changes?',
                          description:
                            'Only continue if you reviewed settings.json and trust the changes for ' +
                            review +
                            '. Spark Lance may run these commands and pass them your configured environment and secrets.',
                          label: 'Trust and apply'
                        })
                      }
                    >
                      Apply changes
                    </Button>
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}
          <div className="grid min-w-0 gap-6 inert:opacity-60" inert={blocked && !archived}>
            {children}
          </div>
        </section>
      </ScrollArea>
      <AlertDialog
        open={dialog.open}
        onOpenChangeComplete={dialog.onOpenChangeComplete}
        onOpenChange={(open, details) => {
          if (!open) {
            if (dialog.target && details.returnValue === 'confirm') {
              void run(dialog.target.action, dialog.target.revision)
            }
            dialog.close()
          }
        }}
      >
        <AlertDialogPopup className="h-fit max-w-sm">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base font-semibold">
              {dialog.target?.title}
            </AlertDialogTitle>
            <AlertDialogDescription>{dialog.target?.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button size="sm" variant="outline" />}>
              Cancel
            </AlertDialogClose>
            <AlertDialogClose
              value="confirm"
              data-agent-confirm={dialog.target?.description}
              render={
                <Button
                  size="sm"
                  variant={dialog.target?.action === 'reset' ? 'destructive' : 'default'}
                />
              }
            >
              {dialog.target?.label}
            </AlertDialogClose>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </>
  )
}
