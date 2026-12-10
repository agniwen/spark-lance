import { useWtermTerminal } from '@renderer/components/page/sessions/use-wterm-terminal'
import { Button } from '@renderer/components/ui/button'
import { Spinner } from '@renderer/components/ui/spinner'
import { toastManager } from '@renderer/components/ui/toast'
import { orpc } from '@renderer/lib/orpc'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import type { AcpProviderStatusDto } from '../../../../../shared/contract'

function useAuthenticationTerminalLifecycle(
  id: string,
  status: ReturnType<typeof useWtermTerminal>['status'],
  exitCode: number | null,
  errorMessage: string | null,
  onFinish: (error?: string) => void
): void {
  useEffect(() => {
    if (status === 'exited') {
      onFinish(exitCode === 0 ? undefined : 'The sign-in command exited before completing.')
    } else if (status === 'error') {
      onFinish(errorMessage ?? 'Could not open the sign-in terminal.')
    }
  }, [errorMessage, exitCode, onFinish, status])

  useEffect(
    () => () => {
      void orpc.terminal.kill.call({ id })
    },
    [id]
  )
}

function AuthenticationTerminal({
  id,
  onFinish
}: {
  readonly id: string
  readonly onFinish: (error?: string) => void
}): React.JSX.Element {
  const { containerRef, status, exitCode, errorMessage } = useWtermTerminal({
    terminalId: id,
    cwd: null,
    active: true,
    attachOnly: true
  })

  useAuthenticationTerminalLifecycle(id, status, exitCode, errorMessage, onFinish)

  return (
    <div className="session-terminal-viewport min-h-64 rounded-lg border" data-active="true">
      <div
        aria-label="Provider sign-in terminal"
        className="session-terminal-surface min-h-64"
        data-selectable
        ref={containerRef}
      />
    </div>
  )
}

const statusLabel = {
  signed_in: 'Signed in',
  sign_in_required: 'Sign-in required',
  not_required: 'No sign-in required',
  unknown: 'Sign-in status unavailable'
}

function useCancelAuthenticationOnClose(
  activeRequest: React.RefObject<AbortController | null>,
  onBusyChange: (busy: boolean) => void
): void {
  useEffect(
    () => () => {
      activeRequest.current?.abort()
      onBusyChange(false)
    },
    [activeRequest, onBusyChange]
  )
}

export function ProviderSignIn({
  provider,
  runtimeDirty,
  onBusyChange
}: {
  readonly provider: AcpProviderStatusDto
  readonly runtimeDirty: boolean
  readonly onBusyChange: (busy: boolean) => void
}): React.JSX.Element {
  const queryClient = useQueryClient()
  const ready = provider.enabled && provider.availability === 'ready'
  const query = useQuery({
    ...orpc.provider.getAuth.queryOptions({ input: { id: provider.id } }),
    enabled: ready && !runtimeDirty
  })
  const [terminalId, setTerminalId] = useState<string | null>(null)
  const activeRequest = useRef<AbortController | null>(null)

  const refreshOptions = (): void => {
    void Promise.all([
      queryClient.invalidateQueries({ queryKey: orpc.provider.getConfig.key() }),
      query.refetch()
    ])
  }

  const mutation = useMutation({
    mutationFn: async (methodId: string) => {
      const controller = new AbortController()
      activeRequest.current = controller
      onBusyChange(true)
      const result = await orpc.provider.authenticate.call(
        { id: provider.id, methodId },
        { signal: controller.signal }
      )
      if (result.error) {
        throw new Error(result.error)
      }
      return result
    },
    onSuccess: (result) => {
      if (result.terminalId) {
        if (activeRequest.current?.signal.aborted) {
          void orpc.terminal.kill.call({ id: result.terminalId })
        } else {
          setTerminalId(result.terminalId)
        }
        return
      }
      toastManager.success('Provider signed in')
      refreshOptions()
    },
    onError: (error) => {
      if (!activeRequest.current?.signal.aborted) {
        toastManager.error('Could not sign in', { description: error.message })
      }
    },
    onSettled: (result) => {
      if (!activeRequest.current?.signal.aborted && !result?.terminalId) {
        onBusyChange(false)
      }
      activeRequest.current = null
    }
  })

  useCancelAuthenticationOnClose(activeRequest, onBusyChange)

  if (!ready || runtimeDirty) {
    return (
      <p className="text-sm text-muted-foreground">
        {!ready
          ? `Enable and set up ${provider.name} before signing in.`
          : 'Save runtime and environment changes before signing in.'}
      </p>
    )
  }
  if (terminalId) {
    return (
      <div className="grid gap-3">
        <AuthenticationTerminal
          id={terminalId}
          onFinish={(error) => {
            setTerminalId(null)
            onBusyChange(false)
            if (error) {
              toastManager.error('Could not sign in', { description: error })
            } else {
              toastManager.success('Provider signed in')
            }
            refreshOptions()
          }}
        />
        <Button
          className="justify-self-end"
          onClick={() => {
            setTerminalId(null)
            onBusyChange(false)
            refreshOptions()
          }}
          size="xs"
          type="button"
          variant="outline"
        >
          Close terminal
        </Button>
      </div>
    )
  }
  if (query.isPending) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner className="size-4" size={16} /> Checking sign-in…
      </div>
    )
  }

  const methods = query.data?.methods ?? []
  const status = query.data?.status ?? 'unknown'
  const failed = query.isError || Boolean(query.data?.error)
  return (
    <div className="grid gap-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium">{statusLabel[status]}</p>
        <Button
          disabled={query.isFetching || mutation.isPending}
          onClick={() => void query.refetch()}
          size="xs"
          type="button"
          variant="outline"
        >
          Refresh status
        </Button>
      </div>
      {failed ? (
        <p className="text-sm text-muted-foreground">
          {query.data?.error ?? 'Could not load sign-in methods.'}
        </p>
      ) : null}
      {!failed && methods.length === 0 && status === 'unknown' ? (
        <p className="text-sm text-muted-foreground">
          This Provider manages sign-in through its own CLI or environment variables.
        </p>
      ) : null}
      {methods.map((method) => (
        <div className="flex items-center justify-between gap-4 border-t pt-3" key={method.id}>
          <div className="min-w-0 space-y-0.5">
            <p className="text-sm font-medium">{method.name}</p>
            <p className="text-xs text-muted-foreground">
              {provider.id === 'codex' && method.id === 'api-key'
                ? 'Save CODEX_API_KEY or OPENAI_API_KEY as a secret in Environment.'
                : method.description}
            </p>
          </div>
          <Button
            disabled={mutation.isPending}
            onClick={() => mutation.mutate(method.id)}
            size="xs"
            type="button"
            variant="outline"
          >
            {mutation.isPending && mutation.variables === method.id ? (
              <Spinner className="size-3.5" size={16} />
            ) : null}
            {method.kind === 'terminal' ? 'Open terminal' : 'Sign in'}
          </Button>
        </div>
      ))}
      {mutation.isPending ? (
        <Button
          className="justify-self-end"
          onClick={() => {
            activeRequest.current?.abort()
            onBusyChange(false)
          }}
          size="xs"
          type="button"
          variant="ghost"
        >
          Cancel sign-in
        </Button>
      ) : null}
    </div>
  )
}
