import { AgentIcon, LightningBoltIcon, ModelIcon } from '@wonder-design/icons-react'
import { Button } from '@renderer/components/ui/button'
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue
} from '@renderer/components/ui/select'
import {
  cancelAgentStream,
  getAgentStreamIsStreaming,
  startAgentStream,
  subscribeAgentStream
} from '@renderer/lib/agent-stream'
import { orpc } from '@renderer/lib/orpc'
import { isAcpProviderId, selectedProviderAtom } from '@renderer/state/workspace/settings-atoms'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useAtom } from 'jotai'
import { memo, useCallback, useId, useMemo, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import type { AcpConfigOptionDto } from '../../../../../shared/contract'
import { ChatComposer } from './chat-composer'
import { useSessionContext } from './session-context'

export interface SessionComposerProps {
  readonly panelId: string
  readonly streamId?: string
  readonly inputLabel?: string
  readonly footerSlot?: ReactNode
}

function ConfigOptionSelect({
  option,
  icon,
  disabled,
  maxWidthClass = 'max-w-36',
  onSelect
}: {
  readonly option: AcpConfigOptionDto
  readonly icon?: ReactNode
  readonly disabled: boolean
  readonly maxWidthClass?: string
  readonly onSelect: (configId: string, value: string) => void
}): React.JSX.Element | null {
  const items = useMemo(
    () => option.options.map((choice) => ({ value: choice.value, label: choice.name })),
    [option.options]
  )
  if (items.length === 0) {
    return null
  }

  return (
    <Select
      disabled={disabled}
      items={items}
      onValueChange={(value) => {
        if (value !== null && value !== option.currentValue) {
          onSelect(option.id, value)
        }
      }}
      value={option.currentValue}
    >
      <SelectTrigger
        aria-label={option.name}
        className={`h-6 min-h-6 w-auto min-w-0 px-2 text-xs ${maxWidthClass}`}
        size="sm"
        variant="ghost"
      >
        {icon}
        <SelectValue />
      </SelectTrigger>
      <SelectPopup>
        {option.options.map((choice) => (
          <SelectItem key={choice.value} value={choice.value}>
            {choice.name}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  )
}

export const SessionComposer = memo(function SessionComposer({
  panelId,
  streamId = 'main',
  inputLabel = 'Task prompt',
  footerSlot
}: SessionComposerProps): React.JSX.Element {
  const statusId = useId()
  const queryClient = useQueryClient()
  const providerQuery = useQuery(orpc.provider.list.queryOptions())
  const [selectedProvider, setSelectedProvider] = useAtom(selectedProviderAtom)
  const { cwd, worktreePath, onBeforeFirstSend, registerComposerInsert } = useSessionContext()
  const subscribe = useCallback(
    (listener: () => void) => subscribeAgentStream(listener, streamId),
    [streamId]
  )
  const getIsStreaming = useCallback(() => getAgentStreamIsStreaming(streamId), [streamId])
  const isStreaming = useSyncExternalStore(subscribe, getIsStreaming)

  const availableProviders = useMemo(
    () =>
      (providerQuery.data?.providers ?? []).filter(
        (provider) => provider.enabled && provider.availability !== 'missing'
      ),
    [providerQuery.data]
  )

  const activeProvider = useMemo(() => {
    if (selectedProvider) {
      const matched = availableProviders.find((provider) => provider.id === selectedProvider)
      if (matched) {
        return matched
      }
    }
    const defaultId = providerQuery.data?.defaultProviderId
    if (defaultId) {
      const matchedDefault = availableProviders.find((provider) => provider.id === defaultId)
      if (matchedDefault) {
        return matchedDefault
      }
    }
    return availableProviders[0] ?? null
  }, [availableProviders, providerQuery.data?.defaultProviderId, selectedProvider])

  const providerConfigOptionsQuery = useQuery({
    ...orpc.provider.getConfig.queryOptions({
      input: {
        id: activeProvider?.id ?? 'grok',
        streamId
      }
    }),
    enabled: activeProvider !== null,
    staleTime: 60_000
  })

  const setConfigMutation = useMutation({
    mutationFn: (input: { readonly configId: string; readonly value: string }) => {
      if (!activeProvider) {
        return Promise.resolve({ options: [] })
      }
      return orpc.provider.setConfigOption.call({
        id: activeProvider.id,
        configId: input.configId,
        value: input.value,
        streamId
      })
    },
    onSuccess: (data) => {
      if (!activeProvider) {
        return
      }
      queryClient.setQueryData(
        orpc.provider.getConfig.queryOptions({
          input: { id: activeProvider.id, streamId }
        }).queryKey,
        data
      )
    }
  })

  const configOptions = useMemo(
    () => providerConfigOptionsQuery.data?.options ?? [],
    [providerConfigOptionsQuery.data?.options]
  )
  const modelOption = useMemo(
    () => configOptions.find((option) => option.kind === 'model') ?? null,
    [configOptions]
  )
  const thoughtOption = useMemo(
    () => configOptions.find((option) => option.kind === 'thought_level') ?? null,
    [configOptions]
  )
  const speedOption = useMemo(
    () => configOptions.find((option) => option.kind === 'speed') ?? null,
    [configOptions]
  )

  const providerItems = useMemo(
    () => availableProviders.map((provider) => ({ value: provider.id, label: provider.name })),
    [availableProviders]
  )

  const handleRegisterInsert = useCallback(
    (insert: (text: string) => void) => registerComposerInsert(panelId, insert),
    [panelId, registerComposerInsert]
  )

  const effectiveCwd = worktreePath ?? cwd

  const handleSend = useCallback(
    (text: string) => {
      void (async () => {
        const proceed = await onBeforeFirstSend(text)
        if (!proceed) {
          return
        }
        await startAgentStream(text, streamId, {
          cwd: effectiveCwd,
          providerId: activeProvider?.id
        })
      })()
    },
    [activeProvider?.id, effectiveCwd, onBeforeFirstSend, streamId]
  )

  const handleCancel = useCallback(() => {
    void cancelAgentStream(streamId)
  }, [streamId])

  const handleSelectConfigOption = useCallback(
    (configId: string, value: string) => {
      setConfigMutation.mutate({ configId, value })
    },
    [setConfigMutation]
  )

  const agentConnected = activeProvider !== null
  const configDisabled = isStreaming || setConfigMutation.isPending
  const statusLabel = providerQuery.isPending
    ? 'Checking agents'
    : providerQuery.isError
      ? 'Host unreachable'
      : activeProvider
        ? `${activeProvider.name} ready`
        : 'No agent configured'

  const combinedFooter = (
    <div className="session-composer-footer">
      {availableProviders.length > 0 && activeProvider ? (
        <Select
          disabled={isStreaming}
          items={providerItems}
          onValueChange={(value) => {
            if (isAcpProviderId(value)) {
              setSelectedProvider(value)
            }
          }}
          value={activeProvider.id}
        >
          <SelectTrigger
            aria-label="ACP agent"
            className="h-6 min-h-6 w-auto min-w-0 px-2 text-xs"
            size="sm"
            variant="ghost"
          >
            <AgentIcon className="size-4 shrink-0" size={16} />
            <SelectValue />
          </SelectTrigger>
          <SelectPopup>
            {availableProviders.map((provider) => (
              <SelectItem key={provider.id} value={provider.id}>
                {provider.name}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      ) : !providerQuery.isPending ? (
        <Button
          className="h-6 px-2 text-xs text-muted-foreground"
          render={<Link search={{ tab: 'providers' }} to="/settings" />}
          size="xs"
          variant="ghost"
        >
          <AgentIcon className="size-4 shrink-0" size={16} />
          <span>Configure ACP agent…</span>
        </Button>
      ) : null}

      {modelOption ? (
        <ConfigOptionSelect
          disabled={configDisabled}
          icon={<ModelIcon className="size-4 shrink-0" size={16} />}
          maxWidthClass="max-w-44"
          onSelect={handleSelectConfigOption}
          option={modelOption}
        />
      ) : null}

      {thoughtOption ? (
        <ConfigOptionSelect
          disabled={configDisabled}
          maxWidthClass="max-w-32"
          onSelect={handleSelectConfigOption}
          option={thoughtOption}
        />
      ) : null}

      {speedOption ? (
        <ConfigOptionSelect
          disabled={configDisabled}
          icon={<LightningBoltIcon className="size-4 shrink-0" size={16} />}
          maxWidthClass="max-w-28"
          onSelect={handleSelectConfigOption}
          option={speedOption}
        />
      ) : null}

      {footerSlot}
    </div>
  )

  return (
    <>
      <span className="sr-only" id={statusId}>
        {statusLabel}
      </span>
      <ChatComposer
        describedBy={statusId}
        footerSlot={combinedFooter}
        inputLabel={inputLabel}
        isStreaming={isStreaming}
        onCancel={handleCancel}
        onRegisterInsert={handleRegisterInsert}
        onSend={handleSend}
        placeholder={activeProvider ? `Ask ${activeProvider.name}…` : 'Describe a task…'}
        streamId={streamId}
        submitDisabled={!agentConnected || isStreaming}
      />
    </>
  )
})
