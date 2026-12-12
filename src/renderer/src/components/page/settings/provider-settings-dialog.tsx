import {
  ProviderLogo,
  providerAccentChoices,
  providerAccentSwatches
} from '@renderer/components/provider-logo'
import { Button } from '@renderer/components/ui/button'
import { Checkbox } from '@renderer/components/ui/checkbox'
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle
} from '@renderer/components/ui/dialog'
import { Input } from '@renderer/components/ui/input'
import { Spinner } from '@renderer/components/ui/spinner'
import { Tabs, TabsList, TabsPanel, TabsTab } from '@renderer/components/ui/tabs'
import { Textarea } from '@renderer/components/ui/textarea'
import { useId, useState } from 'react'
import {
  ArrowDownIcon,
  ArrowUpIcon,
  PlusIcon,
  StarIcon,
  TrashIcon
} from '@renderer/components/icons'
import { useQuery } from '@tanstack/react-query'
import { orpc } from '@renderer/lib/orpc'
import { cn } from '@renderer/lib/utils'
import type {
  AcpProviderEnvironment,
  AcpProviderModelPreference,
  AcpProviderStatusDto
} from '../../../../../shared/contract'
import { ProviderSignIn } from './provider-sign-in'

type ProviderUpdate = Omit<Parameters<typeof orpc.provider.updateConfig.call>[0], 'providerVersion'>
type SettingsTab = 'general' | 'environment' | 'models' | 'sign-in'
type VariableDraft = AcpProviderEnvironment & {
  readonly key: string
  readonly savedSecret?: boolean
}

function ModelPreferences({
  provider,
  preferences,
  onChange
}: {
  readonly provider: AcpProviderStatusDto
  readonly preferences: Array<AcpProviderModelPreference>
  readonly onChange: (next: Array<AcpProviderModelPreference>) => void
}): React.JSX.Element {
  const ready = provider.enabled && provider.availability === 'ready'
  const query = useQuery({
    ...orpc.provider.getConfig.queryOptions({ input: { id: provider.id } }),
    enabled: ready
  })
  const model = query.data?.options.find((option) => option.kind === 'model')
  const choices = new Map(model?.options.map((option) => [option.value, option]))
  const ordered = preferences.filter(({ id }) => choices.has(id))
  const knownIds = new Set(ordered.map(({ id }) => id))
  for (const id of choices.keys()) {
    if (!knownIds.has(id)) {
      ordered.push({ id, favorite: false, hidden: false })
    }
  }
  function update(next: Array<AcpProviderModelPreference>): void {
    onChange([...next, ...preferences.filter(({ id }) => !choices.has(id))])
  }

  if (!ready) {
    return (
      <p className="text-sm text-muted-foreground">
        Enable and set up {provider.name} to load its models.
      </p>
    )
  }
  if (query.isPending) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner /> Loading models…
      </div>
    )
  }
  if (ordered.length === 0) {
    return (
      <div className="space-y-2">
        <p className="text-sm text-muted-foreground">
          {query.isError
            ? 'Could not load models.'
            : 'No models reported. Check sign-in and the Provider’s own model configuration.'}
        </p>
        <Button onClick={() => void query.refetch()} size="xs" type="button" variant="outline">
          Refresh models
        </Button>
      </div>
    )
  }

  return (
    <div className="grid gap-3">
      <p className="text-sm text-muted-foreground">
        Favorites appear first in the chat picker. Hide models you rarely use.
      </p>
      <div className="divide-y overflow-hidden rounded-lg border">
        {ordered.map((preference, index) => {
          const choice = choices.get(preference.id)
          if (!choice) {
            return null
          }
          const change = (patch: Partial<AcpProviderModelPreference>): void =>
            update(
              ordered.map((entry) => (entry.id === preference.id ? { ...entry, ...patch } : entry))
            )
          const move = (offset: number): void => {
            const next = [...ordered]
            const other = next[index + offset]
            if (other === undefined) {
              return
            }
            next[index] = other
            next[index + offset] = preference
            update(next)
          }

          return (
            <div className="flex items-center gap-2 px-3 py-2" key={preference.id}>
              <div className="grid min-w-0 flex-1 gap-0.5">
                <p
                  className={cn('truncate text-sm', preference.hidden && 'text-muted-foreground')}
                  title={choice.name}
                >
                  {choice.name}
                </p>
                {choice.name !== choice.value ? (
                  <p className="truncate text-xs text-muted-foreground" title={choice.value}>
                    {choice.value}
                  </p>
                ) : null}
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs">
                <Checkbox
                  aria-label={`Hide ${choice.name}`}
                  checked={preference.hidden}
                  onCheckedChange={(hidden) => change({ hidden: hidden === true })}
                />
                Hide
              </label>
              <div className="flex items-center gap-1">
                <Button
                  aria-label={`Favorite ${choice.name}`}
                  aria-pressed={preference.favorite}
                  className={
                    preference.favorite
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-muted-foreground'
                  }
                  onClick={() => change({ favorite: !preference.favorite })}
                  size="icon-xs"
                  type="button"
                  variant="ghost"
                >
                  <StarIcon className={preference.favorite ? 'fill-current' : undefined} />
                </Button>
                <Button
                  aria-label={`Move ${choice.name} up`}
                  disabled={index === 0}
                  onClick={() => move(-1)}
                  size="icon-xs"
                  type="button"
                  variant="ghost"
                >
                  <ArrowUpIcon />
                </Button>
                <Button
                  aria-label={`Move ${choice.name} down`}
                  disabled={index === ordered.length - 1}
                  onClick={() => move(1)}
                  size="icon-xs"
                  type="button"
                  variant="ghost"
                >
                  <ArrowDownIcon />
                </Button>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function EnvironmentVariables({
  variables,
  onChange
}: {
  readonly variables: Array<VariableDraft>
  readonly onChange: (variables: Array<VariableDraft>) => void
}): React.JSX.Element {
  return (
    <div className="grid gap-3">
      <p className="text-sm text-muted-foreground">
        Variables apply when Spark Lance launches this Provider. Mark API keys and tokens as
        secrets.
      </p>
      {variables.map((variable, index) => {
        const change = (patch: Partial<VariableDraft>): void =>
          onChange(
            variables.map((entry) => (entry.key === variable.key ? { ...entry, ...patch } : entry))
          )
        return (
          <div
            className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto_auto] items-center gap-2 max-sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
            key={variable.key}
          >
            <Input
              aria-label={`Variable ${index + 1} name`}
              autoComplete="off"
              className="min-w-0 font-mono"
              onChange={(event) => change({ name: event.currentTarget.value })}
              placeholder="VARIABLE_NAME"
              size="sm"
              spellCheck={false}
              value={variable.name}
            />
            <Input
              aria-label={`Variable ${index + 1} value`}
              autoComplete="off"
              className="min-w-0 font-mono"
              onChange={(event) =>
                change({
                  value:
                    variable.secret && variable.savedSecret && event.currentTarget.value === ''
                      ? null
                      : event.currentTarget.value
                })
              }
              placeholder={variable.value === null ? 'Saved • replace' : 'Value'}
              size="sm"
              spellCheck={false}
              type={variable.secret ? 'password' : 'text'}
              value={variable.value ?? ''}
            />
            <label className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs max-sm:col-start-1">
              <Checkbox
                aria-label={`Mark variable ${index + 1} as secret`}
                checked={variable.secret}
                onCheckedChange={(secret) =>
                  change({ secret: secret === true, value: variable.value ?? '' })
                }
              />
              Secret
            </label>
            <Button
              aria-label={`Remove variable ${index + 1}`}
              onClick={() => onChange(variables.filter(({ key }) => key !== variable.key))}
              size="icon-xs"
              type="button"
              variant="ghost"
            >
              <TrashIcon />
            </Button>
          </div>
        )
      })}
      <Button
        className="justify-self-start"
        onClick={() =>
          onChange([...variables, { key: crypto.randomUUID(), name: '', value: '', secret: false }])
        }
        size="xs"
        type="button"
        variant="outline"
      >
        <PlusIcon /> Add variable
      </Button>
    </div>
  )
}

export function ProviderSettingsDialog({
  open,
  onOpenChangeComplete,
  provider,
  onClose,
  onSave,
  saving
}: {
  readonly provider: AcpProviderStatusDto
  readonly open: boolean
  readonly onOpenChangeComplete: (open: boolean) => void
  readonly onClose: () => void
  readonly onSave: (input: ProviderUpdate) => void
  readonly saving: boolean
}): React.JSX.Element {
  const formId = useId()
  const [tab, setTab] = useState<SettingsTab>('general')
  const [name, setName] = useState(provider.displayName)
  const [accent, setAccent] = useState(provider.accent)
  const [command, setCommand] = useState(provider.customCommand)
  const [args, setArgs] = useState(provider.customArgs.join('\n'))
  const [environment, setEnvironment] = useState<Array<VariableDraft>>(() =>
    provider.environment.map((variable) => ({
      ...variable,
      key: variable.name,
      savedSecret: variable.secret
    }))
  )
  const [models, setModels] = useState(provider.models)
  const [authBusy, setAuthBusy] = useState(false)

  const runtimeChanged =
    command !== provider.customCommand || args !== provider.customArgs.join('\n')
  const environmentChanged =
    JSON.stringify(environment.map(({ name, value, secret }) => ({ name, value, secret }))) !==
    JSON.stringify(provider.environment.map(({ name, value, secret }) => ({ name, value, secret })))
  const modelsChanged = JSON.stringify(models) !== JSON.stringify(provider.models)
  const dirty =
    name !== provider.displayName ||
    accent !== provider.accent ||
    runtimeChanged ||
    environmentChanged ||
    modelsChanged

  return (
    <Dialog
      open={open}
      onOpenChangeComplete={onOpenChangeComplete}
      onOpenChange={(nextOpen, details) => {
        if (saving) {
          details.cancel()
        } else if (!nextOpen) {
          onClose()
        }
      }}
    >
      <DialogPopup className="h-fit max-w-xl" closeProps={{ disabled: saving }}>
        <DialogHeader>
          <div className="flex items-center gap-3">
            <ProviderLogo className="size-6" id={provider.id} />
            <div className="min-w-0">
              <DialogTitle className="truncate">{provider.name} settings</DialogTitle>
              <DialogDescription>{provider.description}</DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <DialogPanel className="pt-2!">
          <form
            id={formId}
            onSubmit={(event) => {
              event.preventDefault()
              if (!dirty || saving || authBusy) {
                return
              }
              const update: ProviderUpdate = { id: provider.id, displayName: name, accent }
              if (runtimeChanged) {
                update.customCommand = command
                update.customArgs = args.split(/\r?\n/).filter((arg) => arg.length > 0)
              }
              if (environmentChanged) {
                update.environment = environment.map(({ name, value, secret }) => ({
                  name: name.trim(),
                  value,
                  secret
                }))
              }
              if (modelsChanged) {
                update.models = models
              }
              onSave(update)
            }}
          >
            <Tabs
              className="gap-4"
              onValueChange={(value) => {
                if (value) {
                  setTab(value)
                }
              }}
              value={tab}
            >
              <TabsList aria-label="Provider settings" className="flex-wrap" size="sm">
                <TabsTab value="general">General</TabsTab>
                <TabsTab value="environment">Environment</TabsTab>
                <TabsTab value="models">Models</TabsTab>
                <TabsTab value="sign-in">Sign-in</TabsTab>
              </TabsList>

              <TabsPanel className="min-h-52" value="general">
                <div className="grid gap-4">
                  <label className="grid gap-1.5 text-sm font-medium">
                    Display name
                    <Input
                      maxLength={64}
                      onChange={(event) => setName(event.currentTarget.value)}
                      placeholder={provider.presetName}
                      size="sm"
                      value={name}
                    />
                  </label>
                  <fieldset className="grid gap-1.5">
                    <legend className="mb-1.5 text-sm font-medium">Accent color</legend>
                    <div className="flex flex-wrap gap-2">
                      {providerAccentChoices.map((color) => (
                        <Button
                          aria-label={color.charAt(0).toUpperCase() + color.slice(1)}
                          aria-pressed={accent === color}
                          className={cn(
                            'size-7 rounded-full border-transparent p-0',
                            accent === color && 'border-foreground'
                          )}
                          key={color}
                          onClick={() => setAccent(color)}
                          size="icon-xs"
                          type="button"
                          variant="outline"
                        >
                          <span
                            className={cn('size-3.5 rounded-full', providerAccentSwatches[color])}
                          />
                        </Button>
                      ))}
                    </div>
                  </fieldset>
                  <div className="grid gap-3 border-t pt-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-medium">Runtime</h3>
                      {command || args ? (
                        <Button
                          onClick={() => {
                            setCommand('')
                            setArgs('')
                          }}
                          size="xs"
                          type="button"
                          variant="ghost"
                        >
                          Use defaults
                        </Button>
                      ) : null}
                    </div>
                    <label className="grid gap-1.5 text-xs text-muted-foreground">
                      ACP executable override
                      <Input
                        className="font-mono"
                        onChange={(event) => setCommand(event.currentTarget.value)}
                        placeholder="Use the detected ACP executable"
                        size="sm"
                        spellCheck={false}
                        value={command}
                      />
                    </label>
                    <label className="grid gap-1.5 text-xs text-muted-foreground">
                      Launch arguments (one per line)
                      <Textarea
                        className="min-h-14 font-mono"
                        onChange={(event) => setArgs(event.currentTarget.value)}
                        rows={2}
                        spellCheck={false}
                        value={args}
                      />
                    </label>
                    {provider.resolvedCommand &&
                    provider.resolvedCommand !== provider.customCommand ? (
                      <p className="break-all text-xs text-muted-foreground">
                        Executable in use: {provider.resolvedCommand}
                      </p>
                    ) : null}
                  </div>
                </div>
              </TabsPanel>
              <TabsPanel className="min-h-52" value="environment">
                {tab === 'environment' ? (
                  <EnvironmentVariables onChange={setEnvironment} variables={environment} />
                ) : null}
              </TabsPanel>
              <TabsPanel className="min-h-52" value="models">
                {tab === 'models' ? (
                  <ModelPreferences onChange={setModels} preferences={models} provider={provider} />
                ) : null}
              </TabsPanel>
              <TabsPanel className="min-h-52" value="sign-in">
                {tab === 'sign-in' ? (
                  <ProviderSignIn
                    onBusyChange={setAuthBusy}
                    provider={provider}
                    runtimeDirty={runtimeChanged || environmentChanged}
                  />
                ) : null}
              </TabsPanel>
            </Tabs>
          </form>
        </DialogPanel>
        <DialogFooter>
          <Button disabled={saving} onClick={onClose} size="sm" type="button" variant="outline">
            Cancel
          </Button>
          <Button disabled={!dirty || saving || authBusy} form={formId} size="sm" type="submit">
            {saving ? <Spinner className="size-3.5" /> : null} Save changes
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  )
}
