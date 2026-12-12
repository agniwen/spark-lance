import { ResetIcon, TrashIcon } from '@renderer/components/icons'
import { useDisposeSession } from '@renderer/components/page/sessions/use-dispose-session'
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle
} from '@renderer/components/ui/alert-dialog'
import { Button } from '@renderer/components/ui/button'
import { Spinner } from '@renderer/components/ui/spinner'
import { toastManager } from '@renderer/components/ui/toast'
import { useDialogState } from '@renderer/hooks/use-dialog-state'
import { orpc } from '@renderer/lib/orpc'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import type { SessionDto } from '../../../../../shared/contract'
import { SettingsGroup } from './settings-card'

const archiveDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export function ArchivedSettings(): React.JSX.Element {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const disposeSession = useDisposeSession()
  const deleteDialog = useDialogState<SessionDto>()
  const projects = useQuery(orpc.project.list.queryOptions())
  const projectNames = new Map(projects.data?.map((project) => [project.id, project.name]))
  const sessions = useQuery({
    ...orpc.session.list.queryOptions({ input: { includeArchived: true } }),
    select: (items) => items.filter((session) => session.archivedAtMs !== null)
  })

  const restore = useMutation({
    mutationFn: (id: string) => orpc.session.unarchive.call({ id }),
    onSuccess: async ({ id }) => {
      // Refresh the inactive workspace list before the session route checks for this ID.
      await queryClient.invalidateQueries({ queryKey: orpc.session.list.key(), refetchType: 'all' })
      await navigate({ to: '/sessions/$sessionId', params: { sessionId: id } })
    },
    onError: (error) =>
      toastManager.error('Could not restore session', { description: error.message })
  })

  const remove = useMutation({
    mutationFn: (id: string) => orpc.session.delete.call({ id }),
    onSuccess: async (_result, id) => {
      disposeSession(id)
      await queryClient.invalidateQueries({ queryKey: orpc.session.list.key() })
    },
    onError: (error) =>
      toastManager.error('Could not delete session', { description: error.message })
  })
  const busy = restore.isPending || remove.isPending

  return (
    <>
      <h1 className="text-lg font-semibold" id="settings-title">
        Archived
      </h1>
      <SettingsGroup className="@container min-w-0">
        {sessions.isPending ? (
          <div className="flex items-center gap-2 p-4 text-muted-foreground text-sm">
            <Spinner /> Loading archived sessions…
          </div>
        ) : sessions.isError ? (
          <div className="flex items-center justify-between gap-2 p-4">
            <p className="text-sm text-destructive" role="alert">
              Could not load archived sessions.
            </p>
            <Button size="xs" variant="outline" onClick={() => void sessions.refetch()}>
              Retry
            </Button>
          </div>
        ) : sessions.data.length === 0 ? (
          <p className="p-4 text-muted-foreground text-sm">No archived sessions.</p>
        ) : (
          sessions.data.map((session) => {
            const project = session.projectId ? projectNames.get(session.projectId) : 'Scratch'
            const details = [
              project,
              session.branch,
              archiveDate.format(session.archivedAtMs ?? session.updatedAtMs)
            ]
              .filter(Boolean)
              .join(' · ')
            return (
              <div
                className="grid grid-cols-[1fr_auto_auto] items-center gap-2 px-4 py-3"
                key={session.id}
              >
                <div className="min-w-0 @max-sm:col-span-full">
                  <p
                    className="line-clamp-2 wrap-anywhere text-sm font-medium"
                    title={session.title}
                  >
                    {session.title}
                  </p>
                  <p
                    className="truncate text-xs text-muted-foreground @max-sm:whitespace-normal @max-sm:wrap-anywhere"
                    title={details}
                  >
                    {details}
                  </p>
                </div>
                <Button
                  aria-label={`Restore ${session.title}`}
                  className="@max-sm:col-start-2"
                  disabled={busy}
                  onClick={() => restore.mutate(session.id)}
                  size="xs"
                  variant="outline"
                >
                  <ResetIcon />
                  Restore
                </Button>
                <Button
                  aria-label={`Delete ${session.title}`}
                  className="text-muted-foreground hover:text-destructive"
                  disabled={busy}
                  onClick={() => deleteDialog.show(session)}
                  size="icon-xs"
                  title="Delete permanently"
                  variant="ghost"
                >
                  <TrashIcon />
                </Button>
              </div>
            )
          })
        )}
      </SettingsGroup>
      <AlertDialog
        open={deleteDialog.open}
        onOpenChangeComplete={deleteDialog.onOpenChangeComplete}
        onOpenChange={(open, details) => {
          if (!open) {
            if (deleteDialog.target && details.returnValue === 'confirm') {
              remove.mutate(deleteDialog.target.id)
            }
            deleteDialog.close()
          }
        }}
      >
        <AlertDialogPopup className="h-fit max-w-sm">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base font-semibold">Delete session?</AlertDialogTitle>
            <AlertDialogDescription className="wrap-anywhere">
              “{deleteDialog.target?.title}” and its messages will be permanently deleted.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button size="sm" variant="outline" />}>
              Cancel
            </AlertDialogClose>
            <AlertDialogClose
              data-agent-confirm="Permanently deletes this session and its messages."
              render={<Button size="sm" variant="destructive" />}
              value="confirm"
            >
              Delete permanently
            </AlertDialogClose>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </>
  )
}
