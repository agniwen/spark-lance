import { createHash } from 'node:crypto'
import { normalizeHotkey } from '@tanstack/hotkeys'
import type { HotkeyPlatform } from '@tanstack/hotkeys'
import { settingsFileSchema, settingsJsonSchema } from '../../shared/settings'
import type { PreferencesPatch, SettingsFile } from '../../shared/settings'
import {
  allowedShortcut,
  bindingOverrides,
  defaultBindings,
  shortcutConflict,
  shortcutIds,
  shortcuts
} from '../../shared/shortcuts'
import type { Bindings } from '../../shared/shortcuts'
import { DEFAULT_OVERRIDE, PROVIDER_ORDER } from '../acp/providers'
import type { PersistedAcpSettings } from '../acp/providers'

export const emptyFile: SettingsFile = { $schema: './settings.schema.json' }
export type Secrets = Record<string, string>
const platform: HotkeyPlatform =
  process.platform === 'darwin' ? 'mac' : process.platform === 'win32' ? 'windows' : 'linux'

export function parseJson(text: string) {
  let raw: unknown
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch (error) {
    const position = error instanceof Error ? /position (\d+)/.exec(error.message)?.[1] : undefined
    const lines = text.slice(0, position ? Number(position) : text.length).split('\n')
    throw new Error(
      `Invalid JSON near line ${lines.length}, column ${(lines.at(-1)?.length ?? 0) + 1}. Check commas, quotes and brackets.`,
      { cause: error }
    )
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Settings must be a JSON object.')
  }
  return raw
}

function unknownFields(value: unknown, schema: unknown, path = ''): Array<string> {
  if (!value || typeof value !== 'object' || !schema || typeof schema !== 'object') {
    return []
  }
  if (Array.isArray(value) && 'items' in schema) {
    return value.flatMap((entry, i) => unknownFields(entry, schema.items, `${path}[${i}]`))
  }
  if ('anyOf' in schema && Array.isArray(schema.anyOf)) {
    return (
      schema.anyOf
        .map((part) => unknownFields(value, part, path))
        .sort((a, b) => a.length - b.length)[0] ?? []
    )
  }
  if (!('properties' in schema) || !schema.properties || typeof schema.properties !== 'object') {
    return []
  }
  const properties = schema.properties
  return Object.entries(value).flatMap(([key, child]) => {
    const field = path ? path + '.' + key : key
    const definition: unknown = Object.getOwnPropertyDescriptor(properties, key)?.value
    return definition ? unknownFields(child, definition, field) : [field]
  })
}

function validatedShortcuts(file: SettingsFile, os: HotkeyPlatform) {
  const defaults = defaultBindings(file.chat?.submitWithModEnter ?? false, os)
  const keys: Bindings = { ...defaults }
  for (const id of shortcutIds) {
    const raw = file.shortcuts?.[id]
    if (!raw) {
      continue
    }
    keys[id] = [
      ...new Set(
        raw.map((key, index) => {
          if (!allowedShortcut(id, key, os)) {
            throw new Error(`shortcuts.${id}[${index}] is not a valid shortcut.`)
          }
          return normalizeHotkey(key, os)
        })
      )
    ]
  }
  // Keep older shortcut files valid when the new default was already in use.
  if (
    !file.shortcuts?.submitAlternate &&
    shortcutConflict(keys, 'submitAlternate', keys.submitAlternate, os)
  ) {
    keys.submitAlternate = []
  }
  for (const id of shortcutIds) {
    const conflict = shortcutConflict(keys, id, keys[id], os)
    if (conflict) {
      throw new Error(
        `shortcuts.${id} and shortcuts.${conflict.owner} both use ${conflict.key} (${shortcuts[conflict.owner].label}).`
      )
    }
  }
  return bindingOverrides(keys, defaults)
}

export function decodeSettings(raw: unknown, secrets: Secrets, os = platform) {
  const result = settingsFileSchema['~standard'].validate(raw)
  if ('then' in result) {
    throw new Error('Settings validation must be synchronous.')
  }
  if (result.issues) {
    const issue = result.issues[0]
    const path = issue.path
      ?.map((part) => (typeof part === 'object' ? String(part.key) : String(part)))
      .join('.')
    const detail =
      path?.includes('.environment.') && /never|secret/.test(issue.message)
        ? 'Secret references must contain only a name and secret set to true. Enter the value in Provider settings.'
        : issue.message
    throw new Error([path || 'settings.json', detail].join(' · '))
  }
  const file = result.value
  const keys = validatedShortcuts(file, os)
  const providers: PersistedAcpSettings = {
    defaultProviderId: file.providers?.defaultProviderId ?? null,
    overrides: {}
  }
  for (const id of PROVIDER_ORDER) {
    const entry = file.providers?.overrides?.[id]
    if (!entry) {
      continue
    }
    const path = 'providers.overrides.' + id
    if (
      entry.customCommand?.includes('\0') ||
      entry.customArgs?.some((arg) => !arg || arg.includes('\0'))
    ) {
      throw new Error(path + ' has an invalid command or argument.')
    }
    const names = new Set<string>()
    const environment = (entry.environment ?? []).map((item, index) => {
      const { name } = item
      const key = name.toUpperCase()
      const field = `${path}.environment[${index}]`
      if (names.has(key)) {
        throw new Error(field + ' repeats ' + name + '.')
      }
      names.add(key)
      if (key === 'PATH' && (name !== 'PATH' || item.secret)) {
        throw new Error(field + ' requires a visible PATH in uppercase.')
      }
      const value = item.secret ? secrets[id + ':' + name] : item.value
      if (typeof value !== 'string' || value.includes('\0')) {
        throw new Error(field + ' has no valid local value for ' + name + '.')
      }
      return { name, secret: item.secret ?? false, value }
    })
    const models = (entry.models ?? []).map(({ id, favorite, hidden }) => ({
      id,
      favorite,
      hidden
    }))
    if (new Set(models.map((m) => m.id)).size !== models.length) {
      throw new Error(path + '.models contains duplicate IDs.')
    }
    providers.overrides[id] = {
      enabled: entry.enabled ?? true,
      displayName: entry.displayName?.trim() ?? '',
      customCommand: entry.customCommand?.trim() ?? '',
      customArgs: entry.customArgs ?? [],
      accent: entry.accent ?? 'neutral',
      environment,
      models
    }
  }
  if (providers.defaultProviderId && !providers.overrides[providers.defaultProviderId]?.enabled) {
    throw new Error('providers.defaultProviderId must refer to an enabled provider in overrides.')
  }
  const unknown = unknownFields(file, settingsJsonSchema)
  return {
    file,
    providers,
    shortcuts: keys,
    warning: unknown.length
      ? 'Preserved unrecognized fields including ' + unknown.slice(0, 5).join(', ') + '.'
      : null
  }
}

export type SettingsDocument = ReturnType<typeof decodeSettings>

export function providerRuntime(settings: PersistedAcpSettings) {
  return PROVIDER_ORDER.flatMap((id) => {
    const provider = settings.overrides[id]
    if (!provider) {
      return []
    }
    const { customCommand, customArgs, environment } = provider
    if (!customCommand && !customArgs.length && !environment.length) {
      return []
    }
    const hash = createHash('sha256')
      .update(JSON.stringify([id, customCommand, customArgs, environment]))
      .digest('hex')
    return [{ id, hash }]
  })
}

export function changePreferences(current: SettingsFile, patch: PreferencesPatch): SettingsFile {
  const file = structuredClone(current)
  if (patch.theme !== undefined) {
    file.appearance = {
      ...file.appearance,
      theme: patch.theme === 'system' ? undefined : patch.theme
    }
  }
  if (patch.submitWithModEnter !== undefined) {
    file.chat = { ...file.chat, submitWithModEnter: patch.submitWithModEnter || undefined }
  }
  if (patch.followUpBehavior !== undefined) {
    file.chat = {
      ...file.chat,
      followUpBehavior: patch.followUpBehavior === 'queue' ? undefined : patch.followUpBehavior
    }
  }
  if (patch.shortcuts !== undefined) {
    const next = { ...file.shortcuts }
    for (const id of shortcutIds) {
      const keys = patch.shortcuts[id]
      if (keys) {
        next[id] = [...keys]
      } else {
        delete next[id]
      }
    }
    file.shortcuts = next
  }
  return file
}

export function changeProviders(current: SettingsFile, settings: PersistedAcpSettings) {
  const overrides = { ...current.providers?.overrides }
  const secrets: Secrets = {}
  for (const id of PROVIDER_ORDER) {
    const entry = settings.overrides[id]
    const previous = overrides[id]
    if (!entry) {
      delete overrides[id]
      continue
    }
    const environment = entry.environment.map(({ name, secret, value }) => {
      const old = previous?.environment?.find((item) => item.name === name)
      if (secret) {
        secrets[id + ':' + name] = value
        return { ...old, name, secret: true as const, value: undefined }
      }
      return { ...old, name, value, secret: undefined }
    })
    const models = entry.models.map((model) => ({
      ...previous?.models?.find((item) => item.id === model.id),
      ...model
    }))
    overrides[id] = {
      ...previous,
      enabled: entry.enabled === DEFAULT_OVERRIDE.enabled ? undefined : entry.enabled,
      accent: entry.accent === DEFAULT_OVERRIDE.accent ? undefined : entry.accent,
      displayName: entry.displayName || undefined,
      customCommand: entry.customCommand || undefined,
      customArgs: entry.customArgs.length ? [...entry.customArgs] : undefined,
      environment: environment.length ? environment : undefined,
      models: models.length ? models : undefined
    }
  }
  const providers = {
    ...current.providers,
    defaultProviderId: settings.defaultProviderId ?? undefined,
    overrides: Object.keys(overrides).length ? overrides : undefined
  }
  return { file: { ...current, providers }, secrets }
}

export function serializeSettings(file: SettingsFile) {
  const output: SettingsFile = { ...emptyFile, ...file }
  for (const key of ['appearance', 'chat', 'shortcuts', 'providers'] as const) {
    if (output[key] && Object.values(output[key]).every((value) => value === undefined)) {
      delete output[key]
    }
  }
  return JSON.stringify(output, null, 2) + '\n'
}
