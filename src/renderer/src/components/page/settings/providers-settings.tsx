import { ProviderAccentDot, ProviderLogo } from '@renderer/components/provider-logo'
import { SettingsGroup } from '@renderer/components/page/settings/settings-card'
import { Badge } from '@renderer/components/ui/badge'
import { Button } from '@renderer/components/ui/button'
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
  DialogTrigger
} from '@renderer/components/ui/dialog'
import { Menu, MenuItem, MenuPopup, MenuTrigger } from '@renderer/components/ui/menu'
import {
  Progress,
  ProgressIndicator,
  ProgressLabel,
  ProgressTrack
} from '@renderer/components/ui/progress'
import { Spinner } from '@renderer/components/ui/spinner'
import { Switch } from '@renderer/components/ui/switch'
import { toastManager } from '@renderer/components/ui/toast'
import { useDialogState } from '@renderer/hooks/use-dialog-state'
import { orpc } from '@renderer/lib/orpc'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { MoreIcon, PlusIcon, RefreshIcon } from '@renderer/components/icons'
import { useState } from 'react'
import type {
  AcpProbeResultDto,
  AcpProviderId,
  AcpProviderStatusDto
} from '../../../../../shared/contract'

import { ProviderSettingsDialog } from './provider-settings-dialog'

const SETUP_ERROR_TOAST_ID = 'provider-setup-error'

function notifyProviderError(title: string, error: Error, id?: string): void {
  toastManager.error(title, {
    id,
    description:
      error.message === 'No procedure matched'
        ? 'Restart Spark Lance to load the updated provider actions.'
        : error.message
  })
}

function statusDotClass(
  provider: AcpProviderStatusDto,
  probeResult: AcpProbeResultDto | undefined
): string {
  if (!provider.enabled || provider.availability === 'missing') {
    return 'bg-muted-foreground/40'
  }
  if (probeResult?.ok === true) {
    return 'bg-emerald-500'
  }
  if (probeResult?.ok === false) {
    return 'bg-destructive'
  }
  if (provider.availability === 'needs_bridge') {
    return 'bg-amber-500'
  }
  return 'bg-emerald-500'
}

function statusSummary(provider: AcpProviderStatusDto): string {
  if (provider.availability === 'missing') {
    return provider.customCommand ? 'Configured command not found' : 'CLI not detected on PATH'
  }
  if (provider.availability === 'needs_bridge') {
    const setup = provider.canInstallBridge ? 'ACP bridge required' : 'Node.js and npm required'
    return provider.detectedVersion ? `${provider.detectedVersion} · ${setup}` : setup
  }
  return provider.detectedVersion
    ? `${provider.detectedVersion} · ${provider.transportNote}`
    : provider.transportNote
}

function ProviderRow({
  provider,
  probeResult,
  isProbing,
  isMutating,
  onSetup,
  onRemove,
  onSetDefault,
  onToggleEnabled,
  onProbe,
  onConfigure
}: {
  readonly provider: AcpProviderStatusDto
  readonly probeResult: AcpProbeResultDto | undefined
  readonly isProbing: boolean
  readonly isMutating: boolean
  readonly onSetup: (provider: AcpProviderStatusDto) => void
  readonly onRemove: (id: AcpProviderId, clearBridge?: boolean) => void
  readonly onSetDefault: (id: AcpProviderId) => void
  readonly onToggleEnabled: (id: AcpProviderId, enabled: boolean) => void
  readonly onProbe: (id: AcpProviderId) => void
  readonly onConfigure: (provider: AcpProviderStatusDto) => void
}): React.JSX.Element {
  const canActivate = provider.enabled && provider.availability === 'ready'

  return (
    <div className="grid gap-3 px-4 py-3.5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <ProviderLogo id={provider.id} />
          <div className="grid min-w-0 flex-1 gap-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-medium text-sm text-foreground">{provider.name}</span>
              <ProviderAccentDot accent={provider.accent} />
              <span
                aria-hidden="true"
                className={`size-1.5 shrink-0 rounded-full ${statusDotClass(provider, probeResult)}`}
              />
              {provider.isDefault ? (
                <Badge size="sm" variant="secondary">
                  Default
                </Badge>
              ) : null}
            </div>
            <p className="truncate text-xs text-muted-foreground">{statusSummary(provider)}</p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {canActivate && !provider.isDefault ? (
            <Button
              disabled={isMutating}
              onClick={() => onSetDefault(provider.id)}
              size="xs"
              variant="ghost"
            >
              Set default
            </Button>
          ) : null}
          {provider.availability === 'needs_bridge' ? (
            <Button
              aria-label={`Set up ${provider.name}`}
              disabled={isMutating}
              onClick={() => onSetup(provider)}
              size="xs"
              variant="outline"
            >
              Set up
            </Button>
          ) : (
            <Button
              aria-label={isProbing ? `Testing ${provider.name}` : `Test ${provider.name}`}
              disabled={!canActivate || isProbing}
              onClick={() => onProbe(provider.id)}
              size="xs"
              variant="outline"
            >
              {isProbing ? <Spinner className="size-3.5" /> : null}
              <span>{isProbing ? 'Testing…' : 'Test'}</span>
            </Button>
          )}
          <Menu>
            <MenuTrigger
              aria-label={`Actions for ${provider.name}`}
              render={<Button size="icon-xs" variant="ghost" />}
            >
              <MoreIcon />
            </MenuTrigger>
            <MenuPopup align="end">
              <MenuItem disabled={isMutating} onSelect={() => onConfigure(provider)}>
                Configure
              </MenuItem>
              {provider.canUpdateBridge ? (
                <MenuItem disabled={isMutating || isProbing} onSelect={() => onSetup(provider)}>
                  Update bridge
                </MenuItem>
              ) : null}
              <MenuItem
                disabled={isMutating || isProbing}
                onSelect={() => onRemove(provider.id)}
                variant="destructive"
              >
                Remove provider
              </MenuItem>
              {provider.canClearBridge ? (
                <MenuItem
                  disabled={isMutating || isProbing}
                  onSelect={() => onRemove(provider.id, true)}
                  variant="destructive"
                >
                  Remove and clear bridge
                </MenuItem>
              ) : null}
            </MenuPopup>
          </Menu>
          <Switch
            aria-label={`Enable ${provider.name}`}
            checked={provider.enabled}
            disabled={isMutating}
            onCheckedChange={(checked) => onToggleEnabled(provider.id, checked)}
          />
        </div>
      </div>
    </div>
  )
}

export function ProvidersSettings(): React.JSX.Element {
  const queryClient = useQueryClient()
  const [probeResults, setProbeResults] = useState<
    Partial<Record<AcpProviderId, AcpProbeResultDto>>
  >({})
  const [probingId, setProbingId] = useState<AcpProviderId | null>(null)
  const providersQuery = useQuery(orpc.provider.list.queryOptions())
  const options = providersQuery.data?.availableProviders ?? []
  const configDialog = useDialogState<{ provider: AcpProviderStatusDto; version: number }>()
  const setupDialog = useDialogState<{
    provider: AcpProviderStatusDto | null
    options: typeof options
  }>()

  const invalidateProviders = async (): Promise<void> => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: orpc.provider.list.key() }),
      queryClient.invalidateQueries({ queryKey: orpc.provider.getConfig.key() }),
      queryClient.invalidateQueries({ queryKey: orpc.session.status.key() })
    ])
  }

  const setDefaultMutation = useMutation({
    mutationFn: (id: AcpProviderId) => orpc.provider.setDefault.call({ id }),
    onError: (error) => notifyProviderError('Could not set default provider', error),
    onSuccess: invalidateProviders
  })
  const setupMutation = useMutation({
    mutationFn: async ({
      id,
      action
    }: {
      id: AcpProviderId
      name: string
      action: 'add' | 'installBridge'
    }) => {
      const result = await orpc.provider[action].call({ id })
      if (result.error) {
        throw new Error(result.error)
      }
    },
    onMutate: () => {
      toastManager.dismiss(SETUP_ERROR_TOAST_ID)
    },
    onError: (error, { action }) =>
      notifyProviderError(
        action === 'add' ? 'Could not add provider' : 'Could not install ACP bridge',
        error,
        SETUP_ERROR_TOAST_ID
      ),
    onSuccess: async (_result, { action, name }) => {
      await invalidateProviders()
      setupDialog.close()
      toastManager.success(action === 'add' ? 'Provider added' : `${name} bridge installed`)
    }
  })
  const removeMutation = useMutation({
    mutationFn: async (input: { id: AcpProviderId; clearBridge?: boolean }) => {
      const result = await orpc.provider.remove.call(input)
      if (!result.ok) {
        throw new Error(result.error ?? 'The provider could not be removed.')
      }
    },
    onError: (error) => notifyProviderError('Could not remove provider', error),
    onSuccess: async (_result, { id, clearBridge }) => {
      setProbeResults((current) => ({ ...current, [id]: undefined }))
      await invalidateProviders()
      toastManager.success(clearBridge ? 'Provider and bridge removed' : 'Provider removed')
    }
  })

  const updateConfigMutation = useMutation({
    mutationFn: (input: Parameters<typeof orpc.provider.updateConfig.call>[0]) =>
      orpc.provider.updateConfig.call(input),
    onError: (error) => notifyProviderError('Could not update provider', error),
    onSuccess: async (_result, input) => {
      setProbeResults((current) => ({ ...current, [input.id]: undefined }))
      if (input.displayName !== undefined) {
        configDialog.close()
        toastManager.success('Provider settings saved')
      }
      await invalidateProviders()
    }
  })

  const probeMutation = useMutation({
    mutationFn: async (id: AcpProviderId) => {
      setProbingId(id)
      setProbeResults((current) => {
        const next = { ...current }
        delete next[id]
        return next
      })
      try {
        return await orpc.provider.probe.call({ id })
      } finally {
        setProbingId((current) => (current === id ? null : current))
      }
    },
    onError: (error) => notifyProviderError('Could not test provider', error),
    onSuccess: (result, id) => {
      setProbeResults((current) => ({ ...current, [id]: result }))
      if (result.ok) {
        toastManager.success('Provider connected', {
          description: result.agentName
            ? `${result.agentName}${result.agentVersion ? ` ${result.agentVersion}` : ''} (ACP v${result.protocolVersion ?? 1})`
            : undefined
        })
      } else {
        toastManager.error('Could not test provider', {
          description: result.error ?? 'ACP handshake failed.'
        })
      }
    }
  })

  const providers = providersQuery.data?.providers ?? []
  const setupTarget = setupDialog.target?.provider
  const availableProviders = setupDialog.target?.options ?? []
  const pendingSetup =
    setupMutation.isPending || setupMutation.isSuccess ? setupMutation.variables : null

  function openSetup(provider: AcpProviderStatusDto | null): void {
    setupMutation.reset()
    setupDialog.show({ provider, options })
  }

  const setupActionLabel = setupTarget?.canUpdateBridge ? 'Update bridge' : 'Install bridge'
  const isMutating =
    setDefaultMutation.isPending || updateConfigMutation.isPending || removeMutation.isPending

  return (
    <>
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-lg font-semibold" id="settings-title">
          Providers
        </h1>
        <div className="flex items-center gap-2">
          <Button
            disabled={providersQuery.isFetching}
            onClick={() => void providersQuery.refetch()}
            size="xs"
            variant="ghost"
          >
            <RefreshIcon />
            <span>Refresh</span>
          </Button>
          <Dialog
            open={setupDialog.open}
            onOpenChangeComplete={setupDialog.onOpenChangeComplete}
            onOpenChange={(open, details) => {
              if (setupMutation.isPending) {
                details.cancel()
              } else if (open) {
                openSetup(null)
              } else {
                setupDialog.close()
              }
            }}
          >
            <DialogTrigger render={<Button disabled={providersQuery.isPending} size="xs" />}>
              <PlusIcon />
              <span>Add provider</span>
            </DialogTrigger>
            <DialogPopup
              className="h-fit max-w-sm"
              closeProps={{ disabled: pendingSetup !== null }}
            >
              <DialogHeader>
                <DialogTitle>
                  {setupTarget
                    ? setupTarget.canUpdateBridge
                      ? `Update ${setupTarget.name} bridge`
                      : `Set up ${setupTarget.name}`
                    : 'Add provider'}
                </DialogTitle>
                {setupTarget ? (
                  <DialogDescription>
                    {setupTarget.canUpdateBridge
                      ? 'Update the ACP bridge to use the new speed options.'
                      : setupTarget.canInstallBridge
                        ? 'Install the ACP bridge to use this provider.'
                        : 'Node.js and npm must be available on PATH to install the bridge.'}
                  </DialogDescription>
                ) : null}
              </DialogHeader>
              <DialogPanel className="grid gap-2">
                {setupTarget ? (
                  <Button
                    className="justify-self-end"
                    disabled={
                      !(setupTarget.canUpdateBridge || setupTarget.canInstallBridge) ||
                      pendingSetup !== null
                    }
                    onClick={() =>
                      setupMutation.mutate({
                        id: setupTarget.id,
                        name: setupTarget.name,
                        action: 'installBridge'
                      })
                    }
                    size="sm"
                  >
                    {setupActionLabel}
                  </Button>
                ) : availableProviders.length === 0 ? (
                  <p className="text-muted-foreground text-sm">All providers have been added.</p>
                ) : (
                  availableProviders.map((provider) => (
                    <div className="flex items-center gap-3 py-1" key={provider.id}>
                      <ProviderLogo id={provider.id} />
                      <span className="flex-1 text-sm">{provider.name}</span>
                      <Button
                        aria-label={`Add ${provider.name}`}
                        disabled={pendingSetup !== null}
                        onClick={() => setupMutation.mutate({ ...provider, action: 'add' })}
                        size="xs"
                        variant="outline"
                      >
                        Add
                      </Button>
                    </div>
                  ))
                )}
                {pendingSetup ? (
                  <Progress className="pt-2" value={null}>
                    <ProgressLabel className="text-muted-foreground text-xs">
                      {pendingSetup.action === 'add'
                        ? `Setting up ${pendingSetup.name}…`
                        : `Installing ${pendingSetup.name} bridge…`}
                    </ProgressLabel>
                    <ProgressTrack>
                      <ProgressIndicator className="h-full w-1/3 rounded-full motion-safe:animate-progress-indeterminate motion-reduce:mx-auto" />
                    </ProgressTrack>
                  </Progress>
                ) : null}
              </DialogPanel>
            </DialogPopup>
          </Dialog>
        </div>
      </div>

      <SettingsGroup title="ACP Agents">
        {providersQuery.isPending ? (
          <div className="flex items-center gap-2 px-4 py-4 text-xs text-muted-foreground">
            <Spinner />
            <span>Detecting installed agents…</span>
          </div>
        ) : providersQuery.isError ? (
          <p className="px-4 py-4 text-destructive text-xs" role="alert">
            Could not load providers.
          </p>
        ) : providers.length === 0 ? (
          <p className="px-4 py-4 text-muted-foreground text-sm">No providers added yet.</p>
        ) : (
          providers.map((provider) => (
            <ProviderRow
              isMutating={isMutating}
              isProbing={probingId === provider.id}
              key={provider.id}
              onSetup={openSetup}
              onProbe={(id) => void probeMutation.mutate(id)}
              onRemove={(id, clearBridge) => void removeMutation.mutate({ id, clearBridge })}
              onConfigure={(provider) => {
                updateConfigMutation.reset()
                configDialog.show({ provider, version: providersQuery.data?.providerVersion ?? -1 })
              }}
              onSetDefault={(id) => void setDefaultMutation.mutate(id)}
              onToggleEnabled={(id, enabled) =>
                void updateConfigMutation.mutate({
                  id,
                  enabled,
                  providerVersion: providersQuery.data?.providerVersion ?? -1
                })
              }
              probeResult={probeResults[provider.id]}
              provider={provider}
            />
          ))
        )}
      </SettingsGroup>
      {configDialog.target ? (
        <ProviderSettingsDialog
          key={configDialog.target.provider.id}
          open={configDialog.open}
          onOpenChangeComplete={configDialog.onOpenChangeComplete}
          onClose={configDialog.close}
          onSave={(input) => {
            if (configDialog.target) {
              updateConfigMutation.mutate({
                ...input,
                providerVersion: configDialog.target.version
              })
            }
          }}
          provider={configDialog.target.provider}
          saving={updateConfigMutation.isPending || updateConfigMutation.isSuccess}
        />
      ) : null}
    </>
  )
}
