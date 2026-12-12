import { MoreIcon } from '@renderer/components/icons'
import { ProviderAccentDot, ProviderLogo } from '@renderer/components/provider-logo'
import {
  Menu,
  MenuPopup,
  MenuTrigger,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger
} from '@renderer/components/ui/menu'
import { Button } from '@renderer/components/ui/button'
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue
} from '@renderer/components/ui/select'
import { toastManager } from '@renderer/components/ui/toast'
import {
  cancelAgentStream,
  getAgentStreamSnapshot,
  sendAgentMessage,
  subscribeAgentStream
} from '@renderer/lib/agent-stream'
import type { FollowUpBehavior } from '../../../../../shared/settings'
import { restoreComposerDraftAtom } from '@renderer/state/workspace/session-ui-store'
import { composerOptions } from '@renderer/lib/model-picker'
import { orpc } from '@renderer/lib/orpc'
import { isAcpProviderId } from '../../../../../shared/agent-turn'
import { selectedProviderAtom } from '@renderer/state/workspace/settings-atoms'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useAtom, useSetAtom } from 'jotai'
import {
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useSyncExternalStore,
  useRef,
  useState
} from 'react'
import type { ReactNode } from 'react'
import type { AcpConfigOptionDto, AcpProviderId } from '../../../../../shared/contract'
import { ChatComposer } from './chat-composer'
import { ModelPicker } from './model-picker'
import { useSessionContext } from './session-context'

export interface SessionComposerProps {
  readonly panelId: string
  readonly streamId?: string
  readonly inputLabel?: string
  readonly footerSlot?: ReactNode
}

function useRefreshSessionConfig(
  isStreaming: boolean,
  providerId: AcpProviderId | undefined,
  streamId: string
) {
  const queryClient = useQueryClient()
  const wasStreaming = useRef(isStreaming)
  useEffect(() => {
    if (wasStreaming.current && !isStreaming && providerId) {
      void queryClient.invalidateQueries({
        queryKey: orpc.provider.getConfig.queryOptions({
          input: { id: providerId, streamId }
        }).queryKey
      })
    }
    wasStreaming.current = isStreaming
  }, [isStreaming, queryClient, providerId, streamId])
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
  const { onBeforeFirstSend, registerComposerInsert, envLocked, cwd, worktreePath } =
    useSessionContext()
  const restoreDraft = useSetAtom(restoreComposerDraftAtom)
  const [preparing, setPreparing] = useState(false)
  const starting = useRef(false)
  const subscribe = useCallback(
    (listener: () => void) => subscribeAgentStream(listener, streamId),
    [streamId]
  )
  const getPhase = useCallback(() => getAgentStreamSnapshot(streamId).phase, [streamId])
  const phase = useSyncExternalStore(subscribe, getPhase)
  const getLockedProvider = useCallback(
    () => getAgentStreamSnapshot(streamId).lockedProviderId,
    [streamId]
  )
  const lockedProviderId = useSyncExternalStore(subscribe, getLockedProvider)
  const getQuestion = useCallback(() => getAgentStreamSnapshot(streamId).question, [streamId])
  const question = useSyncExternalStore(subscribe, getQuestion)
  const isStreaming = phase === 'streaming'
  const historyReady = phase !== 'loading' && (phase !== 'error' || !!lockedProviderId)

  const availableProviders = useMemo(
    () =>
      (providerQuery.data?.providers ?? []).filter(
        (provider) => provider.enabled && provider.availability === 'ready'
      ),
    [providerQuery.data]
  )

  const activeProvider = useMemo(() => {
    if (!historyReady) {
      return null
    }
    if (lockedProviderId) {
      return availableProviders.find((provider) => provider.id === lockedProviderId) ?? null
    }
    return (
      availableProviders.find((provider) => provider.id === selectedProvider) ??
      availableProviders.find(
        (provider) => provider.id === providerQuery.data?.defaultProviderId
      ) ??
      availableProviders[0] ??
      null
    )
  }, [
    availableProviders,
    historyReady,
    lockedProviderId,
    providerQuery.data?.defaultProviderId,
    selectedProvider
  ])

  const providerConfigOptionsQuery = useQuery({
    ...orpc.provider.getConfig.queryOptions({
      input: {
        id: activeProvider?.id ?? lockedProviderId ?? 'grok',
        streamId
      }
    }),
    enabled: activeProvider !== null,
    staleTime: 60_000
  })

  useRefreshSessionConfig(isStreaming, activeProvider?.id, streamId)
  const setConfigMutation = useMutation({
    mutationFn: (input: { id: AcpProviderId; configId: string; value: string; streamId: string }) =>
      orpc.provider.setConfigOption.call(input),
    onSuccess: (data, { id, streamId }) => {
      queryClient.setQueryData(
        orpc.provider.getConfig.queryOptions({
          input: { id, streamId }
        }).queryKey,
        data
      )
    },
    onError: (error) =>
      toastManager.error('Could not change setting', { description: error.message })
  })

  const settings = useMemo(
    () =>
      composerOptions(
        activeProvider ? (providerConfigOptionsQuery.data?.options ?? []) : [],
        activeProvider?.models
      ),
    [activeProvider, providerConfigOptionsQuery.data?.options]
  )
  const { mode: modeOption, more: moreOptions } = settings
  const providerItems = useMemo(
    () => availableProviders.map((provider) => ({ value: provider.id, label: provider.name })),
    [availableProviders]
  )

  const handleRegisterInsert = useCallback(
    (insert: (text: string) => void) => registerComposerInsert(panelId, insert),
    [panelId, registerComposerInsert]
  )

  const handleSend = useCallback(
    async (text: string, behavior: FollowUpBehavior) => {
      if (starting.current || !activeProvider) {
        restoreDraft(streamId, text)
        return
      }
      try {
        let directory = worktreePath ?? cwd
        if (!envLocked) {
          starting.current = true
          setPreparing(true)
          const session = await onBeforeFirstSend(text)
          if (!session) {
            restoreDraft(streamId, text)
            return
          }
          directory = session.worktreePath ?? session.cwd
        }
        const result = await sendAgentMessage(
          text,
          streamId,
          {
            cwd: directory,
            providerId: activeProvider.id
          },
          behavior
        )
        if (result === 'unsupported') {
          toastManager.info('Agent does not support steering. Message queued.')
        } else if (result === 'idle') {
          toastManager.info('No active turn to steer. Message queued.')
        } else if (result === 'failed') {
          restoreDraft(streamId, text)
          toastManager.warning('Could not confirm steering. Message restored to the composer.')
        }
      } catch {
        restoreDraft(streamId, text)
        toastManager.error('Could not send message. Draft restored.')
      } finally {
        if (starting.current) {
          starting.current = false
          setPreparing(false)
        }
      }
    },
    [activeProvider, cwd, envLocked, onBeforeFirstSend, restoreDraft, streamId, worktreePath]
  )

  const handleCancel = useCallback(() => {
    void cancelAgentStream(streamId)
  }, [streamId])

  const handleSelectConfigOption = useCallback(
    (
      configId: string,
      value: string,
      onSettled?: (options?: Array<AcpConfigOptionDto>) => void
    ) => {
      if (activeProvider) {
        setConfigMutation.mutate(
          { id: activeProvider.id, configId, value, streamId },
          { onSettled: (data) => onSettled?.(data?.options) }
        )
      }
    },
    [activeProvider, setConfigMutation, streamId]
  )

  const configDisabled = preparing || isStreaming || setConfigMutation.isPending
  const unavailableName =
    lockedProviderId && !activeProvider
      ? (providerQuery.data?.providers.find(({ id }) => id === lockedProviderId)?.name ??
        providerQuery.data?.availableProviders.find(({ id }) => id === lockedProviderId)?.name ??
        lockedProviderId)
      : null
  const statusLabel =
    providerQuery.isPending || !historyReady
      ? 'Checking agents'
      : providerQuery.isError
        ? 'Host unreachable'
        : activeProvider
          ? `${activeProvider.name} ready`
          : unavailableName
            ? `${unavailableName} unavailable`
            : 'No agent configured'

  const combinedFooter = (
    <div className="session-composer-footer">
      {activeProvider && (lockedProviderId || preparing) ? (
        <span className="inline-flex h-6 min-w-0 items-center gap-1.5 border border-transparent px-2 text-xs text-muted-foreground">
          <ProviderLogo className="size-3.5" id={activeProvider.id} />
          <span className="truncate" title={activeProvider.name}>
            {activeProvider.name}
          </span>
          <ProviderAccentDot accent={activeProvider.accent} />
        </span>
      ) : activeProvider ? (
        <Select
          disabled={configDisabled}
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
            <ProviderLogo className="size-3.5" id={activeProvider.id} />
            <SelectValue />
            <ProviderAccentDot accent={activeProvider.accent} />
          </SelectTrigger>
          <SelectPopup>
            {availableProviders.map((provider) => (
              <SelectItem
                icon={<ProviderLogo className="size-4" id={provider.id} />}
                key={provider.id}
                value={provider.id}
              >
                {provider.name}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      ) : historyReady && !providerQuery.isPending ? (
        <Button
          className="h-6 px-2 text-xs text-muted-foreground"
          render={<Link search={{ tab: 'providers' }} to="/settings" />}
          size="xs"
          variant="ghost"
        >
          <span>{unavailableName ? `Configure ${unavailableName}…` : 'Configure ACP agent…'}</span>
        </Button>
      ) : null}

      <ModelPicker
        key={activeProvider?.id}
        settings={settings}
        disabled={preparing || isStreaming}
        pending={setConfigMutation.isPending ? setConfigMutation.variables : undefined}
        onSelect={handleSelectConfigOption}
      />
      {modeOption ? (
        <Select
          disabled={configDisabled}
          items={modeOption.options.map((choice) => ({ value: choice.value, label: choice.name }))}
          onValueChange={(value) => {
            if (value !== null && value !== modeOption.currentValue) {
              handleSelectConfigOption(modeOption.id, value)
            }
          }}
          value={modeOption.currentValue}
        >
          <SelectTrigger
            aria-label={modeOption.name}
            className="h-6 min-h-6 w-auto min-w-0 max-w-32 px-2 text-xs"
            size="sm"
            variant="ghost"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectPopup>
            {modeOption.options.map((choice) => (
              <SelectItem
                key={choice.value}
                value={choice.value}
                title={choice.description ?? undefined}
              >
                {choice.name}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      ) : null}
      {moreOptions.length ? (
        <Menu>
          <MenuTrigger
            disabled={configDisabled}
            render={
              <Button
                aria-label="More agent settings"
                variant="ghost"
                size="xs"
                className="size-6 p-0"
              >
                <MoreIcon className="size-3.5" />
              </Button>
            }
          />
          <MenuPopup side="top" align="start">
            {moreOptions.map((option) => (
              <MenuSub key={option.id}>
                <MenuSubTrigger>
                  <span className="max-w-48 truncate">{option.name}</span>
                  <span className="ml-auto max-w-32 truncate text-xs text-muted-foreground">
                    {option.options.find((choice) => choice.value === option.currentValue)?.name}
                  </span>
                </MenuSubTrigger>
                <MenuSubPopup>
                  <MenuRadioGroup
                    aria-label={option.name}
                    value={option.currentValue}
                    onValueChange={(value) => {
                      if (value !== option.currentValue && !configDisabled) {
                        handleSelectConfigOption(option.id, value)
                      }
                    }}
                  >
                    {option.options.map((choice) => (
                      <MenuRadioItem
                        key={choice.value}
                        value={choice.value}
                        title={choice.description ?? undefined}
                      >
                        {choice.name}
                      </MenuRadioItem>
                    ))}
                  </MenuRadioGroup>
                </MenuSubPopup>
              </MenuSub>
            ))}
          </MenuPopup>
        </Menu>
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
        question={question}
        onCancel={handleCancel}
        onRegisterInsert={handleRegisterInsert}
        onSend={handleSend}
        placeholder={activeProvider ? `Ask ${activeProvider.name}…` : 'Describe a task…'}
        streamId={streamId}
        submitDisabled={!activeProvider || preparing || setConfigMutation.isPending}
      />
    </>
  )
})
