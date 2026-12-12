import { createHash, randomUUID } from 'node:crypto'
import { EventEmitter, on } from 'node:events'
import {
  accessSync,
  constants,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  unwatchFile,
  watchFile,
  writeFileSync
} from 'node:fs'
import { dirname, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { settingsJsonSchema } from '../../shared/settings'
import type { PreferencesPatch, SettingsSnapshot } from '../../shared/settings'
import { loadLegacySettings, PROVIDER_ORDER } from '../acp/providers'
import type { PersistedAcpSettings, ProviderSettingsRepository } from '../acp/providers'
import {
  changePreferences,
  changeProviders,
  decodeSettings,
  emptyFile,
  parseJson,
  providerRuntime,
  serializeSettings
} from './document'
import type { Secrets, SettingsDocument } from './document'

function read(path: string) {
  try {
    return readFileSync(path, 'utf8')
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return null
    }
    throw error
  }
}

function replace(path: string, content: string, followLink = false) {
  const target = followLink && existsSync(path) ? realpathSync(path) : path
  if (existsSync(target)) {
    accessSync(target, constants.W_OK)
  }
  mkdirSync(dirname(target), { recursive: true, mode: 0o700 })
  const temp = target + '.' + randomUUID() + '.tmp'
  try {
    writeFileSync(temp, content, { flag: 'wx', mode: 0o600 })
    renameSync(temp, target)
  } finally {
    rmSync(temp, { force: true })
  }
}

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Could not read settings.'
}

interface PrivateSettings {
  secrets: Secrets
  trusted: Array<string>
}

function readPrivate(path: string): PrivateSettings {
  const text = read(path)
  if (text === null) {
    return { secrets: {}, trusted: [] }
  }
  const raw = parseJson(text)
  if (
    raw &&
    typeof raw === 'object' &&
    'trusted' in raw &&
    Array.isArray(raw.trusted) &&
    raw.trusted.every((key) => typeof key === 'string') &&
    'secrets' in raw &&
    raw.secrets &&
    typeof raw.secrets === 'object' &&
    !Array.isArray(raw.secrets) &&
    Object.values(raw.secrets).every((value) => typeof value === 'string')
  ) {
    return { trusted: raw.trusted, secrets: Object.fromEntries(Object.entries(raw.secrets)) }
  }
  throw new Error('The local provider secret store is invalid.')
}

export class SettingsStore implements ProviderSettingsRepository {
  readonly path: string
  readonly backup: string
  private readonly privatePath: string
  private readonly events = new EventEmitter()
  private local: PrivateSettings = { secrets: {}, trusted: [] }
  private active: SettingsDocument = decodeSettings(emptyFile, {})
  private raw: string | null = null
  private revision = 0
  private providerVersion = 0
  private error: string | null = null
  private review: string | null = null
  private warning: string | null = null
  private hasValidFile = false
  private initialized = false

  constructor(
    readonly home: string,
    readonly userData: string
  ) {
    this.path = join(home, 'settings.json')
    this.backup = join(home, 'settings.last-good.json')
    const profile = createHash('sha256').update(home).digest('hex').slice(0, 16)
    this.privatePath = join(userData, `settings-private-${profile}.json`)
  }

  get providers() {
    return this.active.providers
  }

  snapshot(): SettingsSnapshot {
    const { file, shortcuts } = this.active
    return {
      revision: this.revision,
      providerVersion: this.providerVersion,
      theme: file.appearance?.theme ?? 'system',
      followUpBehavior: file.chat?.followUpBehavior ?? 'queue',
      submitWithModEnter: file.chat?.submitWithModEnter ?? false,
      shortcuts: Object.fromEntries(
        Object.entries(shortcuts).map(([key, value]) => [key, [...value]])
      ),
      source: this.error || this.review ? (this.hasValidFile ? 'last-good' : 'defaults') : 'file',
      error: this.error,
      review: this.review,
      warning: this.warning ?? this.active.warning
    }
  }

  private publish() {
    this.revision++
    this.events.emit('change')
    return this.snapshot()
  }

  async *changes(signal?: AbortSignal) {
    const events = on(this.events, 'change', { signal })
    try {
      yield this.snapshot()
      for await (const _event of events) {
        yield this.snapshot()
      }
    } catch (error) {
      if (!signal?.aborted) {
        throw error
      }
    } finally {
      await events.return?.()
    }
  }

  watch() {
    let timer: ReturnType<typeof setTimeout> | undefined
    const changed = () => {
      clearTimeout(timer)
      timer = setTimeout(() => this.reload(), 250)
    }
    watchFile(this.path, { persistent: false, interval: 300 }, changed)
    return () => {
      clearTimeout(timer)
      unwatchFile(this.path, changed)
    }
  }

  private ensureSchema() {
    const path = join(this.home, 'settings.schema.json')
    const text = JSON.stringify(settingsJsonSchema, null, 2) + '\n'
    if (read(path) !== text) {
      replace(path, text)
    }
  }

  initialize(legacy: PreferencesPatch = {}) {
    if (this.initialized) {
      return this.reload()
    }
    this.initialized = true
    try {
      this.local = readPrivate(this.privatePath)
      this.raw = read(this.path)
      if (this.raw === null) {
        const migrate = !existsSync(this.backup) && !existsSync(this.privatePath)
        if (migrate) {
          const previous = loadLegacySettings(join(this.userData, 'acp-settings.json'))
          if (
            previous.defaultProviderId &&
            !previous.overrides[previous.defaultProviderId]?.enabled
          ) {
            previous.defaultProviderId = null
          }

          const { file, secrets } = changeProviders(changePreferences(emptyFile, legacy), previous)
          this.commit(serializeSettings(file), secrets)
        } else {
          this.commit(serializeSettings(emptyFile))
        }
      } else {
        this.load(this.raw)
      }
    } catch (error) {
      this.error = message(error)
    }
    if (this.error || this.review) {
      try {
        const text = read(this.backup)
        if (text !== null) {
          const backup = decodeSettings(parseJson(text), this.local.secrets)
          if (!this.untrusted(backup).length) {
            this.activate(backup)
          }
        }
      } catch {
        this.warning = 'The settings backup could not be loaded.'
      }
    }
    try {
      this.ensureSchema()
    } catch (error) {
      this.warning = message(error)
    }
    return this.publish()
  }

  private untrusted(doc: SettingsDocument) {
    return providerRuntime(doc.providers).filter(({ hash }) => !this.local.trusted.includes(hash))
  }

  private activate(doc: SettingsDocument) {
    const previous = this.providers
    this.active = doc
    this.hasValidFile = true
    if (!isDeepStrictEqual(previous, doc.providers)) {
      this.providerVersion++
      for (const id of PROVIDER_ORDER) {
        if (!isDeepStrictEqual(previous.overrides[id], doc.providers.overrides[id])) {
          this.onProviderChange?.(id)
        }
      }
    }
  }

  onProviderChange?: (id: (typeof PROVIDER_ORDER)[number]) => void

  private accept(doc: SettingsDocument, text: string) {
    this.error = null
    this.review = null
    this.warning = null
    this.raw = text
    this.activate(doc)
    try {
      if (read(this.backup) !== text) {
        replace(this.backup, text)
      }
    } catch (error) {
      this.warning = 'Could not save the recovery copy. ' + message(error)
    }
    return this.publish()
  }

  private load(text: string) {
    const doc = decodeSettings(parseJson(text), this.local.secrets)
    const review = this.untrusted(doc)
    if (review.length) {
      this.review = review.map(({ id }) => id).join(', ')
      this.error = null
      return this.publish()
    }
    return this.accept(doc, text)
  }

  reload(force = false) {
    if (!this.initialized) {
      return this.snapshot()
    }
    try {
      const text = read(this.path)
      if (!force && text === this.raw && !this.error) {
        return this.snapshot()
      }
      this.raw = text
      this.local = readPrivate(this.privatePath)
      if (text === null) {
        return this.commit(serializeSettings(emptyFile))
      }
      this.review = null
      return this.load(text)
    } catch (error) {
      this.error = message(error)
      this.review = null
      return this.publish()
    }
  }

  assertProviderVersion(version: number) {
    this.assertWritable()
    if (version !== this.providerVersion) {
      throw new Error(
        'Provider settings changed on disk. Reopen the provider to review its latest settings.'
      )
    }
  }

  assertWritable(revision = this.revision) {
    this.checkCurrent(revision)
    if (this.error || this.review) {
      throw new Error('Resolve the settings file warning before saving changes.')
    }
  }

  private checkCurrent(revision: number) {
    if (!this.initialized) {
      throw new Error('Settings have not loaded yet.')
    }
    if (read(this.path) !== this.raw) {
      this.reload(true)
    }
    if (this.revision !== revision) {
      throw new Error('Settings changed on disk. Review the new values and try again.')
    }
  }

  private commit(text: string, secrets = this.local.secrets) {
    const doc = decodeSettings(parseJson(text), secrets)
    const local = { secrets, trusted: providerRuntime(doc.providers).map(({ hash }) => hash) }
    // Trust and ciphertext live outside the editable home. Roll back if replacing the public file fails.
    const privateChanged = !isDeepStrictEqual(local, this.local) || !existsSync(this.privatePath)
    if (privateChanged) {
      replace(this.privatePath, JSON.stringify(local))
    }
    try {
      if (read(this.path) !== this.raw) {
        throw new Error('Settings changed on disk. Please retry.')
      }
      if (text !== this.raw) {
        replace(this.path, text, true)
      }
    } catch (error) {
      if (privateChanged) {
        replace(this.privatePath, JSON.stringify(this.local))
      }
      throw error
    }
    this.local = local
    return this.accept(doc, text)
  }

  update(revision: number, patch: PreferencesPatch) {
    this.assertWritable(revision)
    return this.commit(serializeSettings(changePreferences(this.active.file, patch)))
  }

  writeProviders(settings: PersistedAcpSettings) {
    this.assertWritable()
    const { file, secrets } = changeProviders(this.active.file, settings)
    this.commit(serializeSettings(file), secrets)
  }

  action(revision: number, action: 'restore' | 'reset' | 'approve' | 'reload') {
    if (action === 'reload') {
      const next = this.reload(true)
      try {
        this.ensureSchema()
      } catch (error) {
        this.warning = message(error)
        return this.publish()
      }
      return next
    }
    this.checkCurrent(revision)
    if (action === 'approve') {
      if (!this.review || !this.raw) {
        throw new Error('No provider changes to approve.')
      }
      return this.commit(this.raw)
    }
    if (action === 'restore' && !this.hasValidFile) {
      throw new Error('No valid backup is available.')
    }
    if (this.raw !== null) {
      const filename = 'settings.backup-' + Date.now() + '-' + randomUUID() + '.json'
      writeFileSync(join(this.home, filename), this.raw, { flag: 'wx', mode: 0o600 })
    }
    return action === 'restore'
      ? this.commit(serializeSettings(this.active.file))
      : this.commit(serializeSettings(emptyFile))
  }
}
