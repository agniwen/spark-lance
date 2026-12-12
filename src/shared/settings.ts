import { type } from 'arktype'

export const acpProviderIdSchema = type(
  "'grok' | 'codex' | 'pi' | 'claude' | 'opencode' | 'antigravity'"
)
export const providerAccent = type("'neutral' | 'blue' | 'violet' | 'green' | 'amber' | 'rose'")
export const providerEnvName = type('/^[A-Za-z_][A-Za-z0-9_]*$/')
export const providerModelPreference = type({
  id: 'string > 0',
  favorite: 'boolean',
  hidden: 'boolean'
})

const fileEnvironment = type({
  name: providerEnvName,
  'secret?': 'false',
  value: 'string'
}).or({ name: providerEnvName, secret: 'true', 'value?': 'never' })

const providerOverride = type({
  'enabled?': 'boolean',
  'customCommand?': 'string',
  'customArgs?': 'string[]',
  'displayName?': 'string <= 64',
  'accent?': providerAccent,
  'environment?': fileEnvironment.array(),
  'models?': providerModelPreference.array()
})

const keyList = type('string[]')
const shortcutSettings = type({
  'toggleSidebar?': keyList,
  'toggleSidePanel?': keyList,
  'renameSession?': keyList,
  'archiveSession?': keyList,
  'submitMessage?': keyList,
  'submitAlternate?': keyList,
  'insertLineBreak?': keyList,
  'undo?': keyList,
  'redo?': keyList,
  'findTerminal?': keyList,
  'nextMatch?': keyList,
  'previousMatch?': keyList,
  'closeSearch?': keyList,
  'renameTerminal?': keyList
})

const followUpBehavior = type("'queue' | 'steer'")
const theme = type("'light' | 'dark' | 'system'")
export const settingsFileSchema = type({
  '$schema?': 'string',
  'appearance?': { 'theme?': theme },
  'chat?': { 'submitWithModEnter?': 'boolean', 'followUpBehavior?': followUpBehavior },
  'shortcuts?': shortcutSettings,
  'providers?': {
    'defaultProviderId?': acpProviderIdSchema.or('null'),
    'overrides?': {
      'grok?': providerOverride,
      'codex?': providerOverride,
      'claude?': providerOverride,
      'pi?': providerOverride,
      'opencode?': providerOverride,
      'antigravity?': providerOverride
    }
  }
})

export const settingsJsonSchema = settingsFileSchema.toJsonSchema()
export const preferencesSchema = type({
  'theme?': theme,
  'submitWithModEnter?': 'boolean',
  'followUpBehavior?': followUpBehavior,
  'shortcuts?': shortcutSettings
})

export const settingsSnapshotSchema = type({
  revision: 'number',
  providerVersion: 'number',
  theme,
  submitWithModEnter: 'boolean',
  followUpBehavior,
  shortcuts: shortcutSettings,
  source: "'file' | 'last-good' | 'defaults'",
  error: 'string | null',
  warning: 'string | null',
  review: 'string | null'
})

export type FollowUpBehavior = typeof followUpBehavior.infer
export type SettingsFile = typeof settingsFileSchema.infer
export type PreferencesPatch = typeof preferencesSchema.infer
export type SettingsSnapshot = typeof settingsSnapshotSchema.infer
