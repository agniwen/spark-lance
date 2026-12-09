import { ChevronDownIcon, ChevronRightIcon, RefreshIcon } from '@wonder-design/icons-react'
import { SettingsGroup } from '@renderer/components/page/settings/settings-card'
import { Badge } from '@renderer/components/ui/badge'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { Spinner } from '@renderer/components/ui/spinner'
import { Switch } from '@renderer/components/ui/switch'
import { orpc } from '@renderer/lib/orpc'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import type {
  AcpProbeResultDto,
  AcpProviderId,
  AcpProviderStatusDto
} from '../../../../../shared/contract'

function parseArgsInput(raw: string): Array<string> {
  return raw
    .trim()
    .split(/\s+/)
    .filter((token) => token.length > 0)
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
  if (provider.availability === 'adapter_npx') {
    return 'bg-amber-500'
  }
  return 'bg-emerald-500'
}

function bridgeBadgeLabel(provider: AcpProviderStatusDto): string {
  if (provider.resolvedCommand && /bunx(\.exe)?$/i.test(provider.resolvedCommand)) {
    return 'bunx bridge'
  }
  return 'npx bridge'
}

function statusSummary(provider: AcpProviderStatusDto): string {
  if (provider.detectedVersion) {
    return `${provider.detectedVersion} · ${provider.transportNote}`
  }
  if (provider.availability === 'ready') {
    return provider.transportNote
  }
  return `Not detected on PATH · ${provider.transportNote}`
}

function ProviderRow({
  provider,
  probeResult,
  isProbing,
  isMutating,
  onSetDefault,
  onToggleEnabled,
  onProbe,
  onSaveConfig
}: {
  readonly provider: AcpProviderStatusDto
  readonly probeResult: AcpProbeResultDto | undefined
  readonly isProbing: boolean
  readonly isMutating: boolean
  readonly onSetDefault: (id: AcpProviderId) => void
  readonly onToggleEnabled: (id: AcpProviderId, enabled: boolean) => void
  readonly onProbe: (id: AcpProviderId) => void
  readonly onSaveConfig: (id: AcpProviderId, command: string, args: ReadonlyArray<string>) => void
}): React.JSX.Element {
  const [expanded, setExpanded] = useState(false)
  const [commandDraft, setCommandDraft] = useState(provider.customCommand)
  const [argsDraft, setArgsDraft] = useState(provider.customArgs.join(' '))

  const canActivate = provider.enabled && provider.availability !== 'missing'

  return (
    <div className="grid gap-3 px-4 py-3.5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <span
            aria-hidden="true"
            className={`mt-1.5 size-2 shrink-0 rounded-full ${statusDotClass(provider, probeResult)}`}
          />
          <div className="grid min-w-0 flex-1 gap-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-medium text-sm text-foreground">{provider.name}</span>
              {provider.isDefault ? (
                <Badge size="sm" variant="secondary">
                  Default
                </Badge>
              ) : null}
              {provider.availability === 'adapter_npx' ? (
                <Badge size="sm" variant="outline">
                  {bridgeBadgeLabel(provider)}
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
          <Button
            disabled={!canActivate || isProbing}
            onClick={() => onProbe(provider.id)}
            size="xs"
            variant="outline"
          >
            {isProbing ? <Spinner className="size-3.5" size={16} /> : null}
            <span>{isProbing ? 'Testing…' : 'Test'}</span>
          </Button>
          <Button
            aria-expanded={expanded}
            aria-label={`Configure ${provider.name}`}
            onClick={() => {
              if (!expanded) {
                setCommandDraft(provider.customCommand)
                setArgsDraft(provider.customArgs.join(' '))
              }
              setExpanded((value) => !value)
            }}
            size="icon-xs"
            variant="ghost"
          >
            {expanded ? (
              <ChevronDownIcon className="size-4" size={16} />
            ) : (
              <ChevronRightIcon className="size-4" size={16} />
            )}
          </Button>
          <Switch
            aria-label={`Enable ${provider.name}`}
            checked={provider.enabled}
            disabled={isMutating}
            onCheckedChange={(checked) => onToggleEnabled(provider.id, checked)}
          />
        </div>
      </div>

      {probeResult ? (
        <p
          className={`ps-4.5 text-xs ${
            probeResult.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-destructive'
          }`}
        >
          {probeResult.ok
            ? `Connected · ${probeResult.agentName ?? provider.name}${
                probeResult.agentVersion ? ` ${probeResult.agentVersion}` : ''
              } (ACP v${probeResult.protocolVersion ?? 1})`
            : (probeResult.error ?? 'Handshake failed')}
        </p>
      ) : null}

      {expanded ? (
        <div className="grid gap-3 ps-4.5 pt-1">
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="grid gap-1">
              <span className="text-xs text-muted-foreground">Command override</span>
              <Input
                onChange={(event) => setCommandDraft(event.currentTarget.value)}
                placeholder={provider.resolvedCommand ?? 'e.g. codex-acp or /path/to/bin'}
                size="sm"
                value={commandDraft}
              />
            </label>
            <label className="grid gap-1">
              <span className="text-xs text-muted-foreground">Arguments</span>
              <Input
                onChange={(event) => setArgsDraft(event.currentTarget.value)}
                placeholder={provider.resolvedArgs.join(' ') || 'e.g. --stdio'}
                size="sm"
                value={argsDraft}
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="truncate font-mono text-xs text-muted-foreground">
              {provider.resolvedCommand
                ? `${provider.resolvedCommand} ${provider.resolvedArgs.join(' ')}`.trim()
                : 'No executable resolved'}
            </span>
            <div className="flex items-center gap-1.5">
              {provider.customCommand.length > 0 || provider.customArgs.length > 0 ? (
                <Button
                  disabled={isMutating}
                  onClick={() => {
                    setCommandDraft('')
                    setArgsDraft('')
                    onSaveConfig(provider.id, '', [])
                  }}
                  size="xs"
                  variant="ghost"
                >
                  Reset
                </Button>
              ) : null}
              <Button
                disabled={isMutating}
                onClick={() => onSaveConfig(provider.id, commandDraft, parseArgsInput(argsDraft))}
                size="xs"
                variant="secondary"
              >
                Save
              </Button>
            </div>
          </div>
        </div>
      ) : null}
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

  const invalidateProviders = async (): Promise<void> => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: orpc.provider.list.key() }),
      queryClient.invalidateQueries({ queryKey: orpc.provider.getConfig.key() }),
      queryClient.invalidateQueries({ queryKey: orpc.session.status.key() })
    ])
  }

  const setDefaultMutation = useMutation({
    mutationFn: (id: AcpProviderId) => orpc.provider.setDefault.call({ id }),
    onSuccess: invalidateProviders
  })

  const updateConfigMutation = useMutation({
    mutationFn: (input: {
      id: AcpProviderId
      enabled?: boolean
      customCommand?: string
      customArgs?: Array<string>
    }) => orpc.provider.updateConfig.call(input),
    onSuccess: invalidateProviders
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
    onSuccess: (result, id) => {
      setProbeResults((current) => ({ ...current, [id]: result }))
    }
  })

  const providers = providersQuery.data?.providers ?? []
  const isMutating = setDefaultMutation.isPending || updateConfigMutation.isPending

  return (
    <>
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-lg font-semibold" id="settings-title">
          Providers
        </h1>
        <Button
          disabled={providersQuery.isFetching}
          onClick={() => void providersQuery.refetch()}
          size="xs"
          variant="ghost"
        >
          <RefreshIcon className="size-4" size={16} />
          <span>Refresh</span>
        </Button>
      </div>

      <SettingsGroup title="ACP Agents">
        {providersQuery.isPending ? (
          <div className="flex items-center gap-2 px-4 py-4 text-xs text-muted-foreground">
            <Spinner className="size-4" size={16} />
            <span>Detecting installed agents…</span>
          </div>
        ) : (
          providers.map((provider) => (
            <ProviderRow
              isMutating={isMutating}
              isProbing={probingId === provider.id}
              key={provider.id}
              onProbe={(id) => void probeMutation.mutate(id)}
              onSaveConfig={(id, customCommand, customArgs) =>
                void updateConfigMutation.mutate({
                  id,
                  enabled: customCommand.trim().length > 0 ? true : provider.enabled,
                  customCommand,
                  customArgs: [...customArgs]
                })
              }
              onSetDefault={(id) => void setDefaultMutation.mutate(id)}
              onToggleEnabled={(id, enabled) => void updateConfigMutation.mutate({ id, enabled })}
              probeResult={probeResults[provider.id]}
              provider={provider}
            />
          ))
        )}
      </SettingsGroup>
    </>
  )
}
