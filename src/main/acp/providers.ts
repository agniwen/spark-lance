import { execFile } from 'node:child_process'
import { accessSync, constants, readdirSync, readFileSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'
import type {
  AcpProviderAccent,
  AcpProviderAvailability,
  AcpProviderEnvironment,
  AcpProviderId,
  AcpProviderModelPreference,
  AcpProviderStatusDto
} from '../../shared/contract'
import { resolveSparkLanceHome } from '../spark-lance-home'
import { installManagedBridge, managedBridgeEntry, npmInstallCommand } from './managed-bridge'
import type { BridgePackage } from './managed-bridge'

const execFileAsync = promisify(execFile)

export const PROVIDER_ORDER: ReadonlyArray<AcpProviderId> = [
  'grok',
  'codex',
  'pi',
  'claude',
  'opencode',
  'antigravity'
]

interface ProviderPreset {
  readonly id: AcpProviderId
  readonly name: string
  readonly description: string
  readonly transportNote: string
  readonly nativeBinary: string
  readonly nativeArgs: ReadonlyArray<string>
  readonly nativeEnv: Readonly<Record<string, string>>
  readonly adapterBinaries: ReadonlyArray<string>
  readonly bridge?: BridgePackage
  readonly previousBridgeVersion?: string
}

const PROVIDER_PRESETS: Record<AcpProviderId, ProviderPreset> = {
  opencode: {
    id: 'opencode',
    name: 'OpenCode',
    description: 'OpenCode CLI via native ACP',
    transportNote: 'Native ACP (opencode acp)',
    nativeBinary: 'opencode',
    nativeArgs: ['acp'],
    nativeEnv: {},
    adapterBinaries: []
  },
  antigravity: {
    id: 'antigravity',
    name: 'Antigravity',
    description: 'Google Antigravity CLI via native ACP',
    transportNote: 'Native ACP (agy acp)',
    nativeBinary: 'agy',
    nativeArgs: ['acp'],
    nativeEnv: {},
    adapterBinaries: []
  },
  grok: {
    id: 'grok',
    name: 'Grok',
    description: 'xAI Grok CLI via native ACP stdio transport',
    transportNote: 'Native ACP (grok agent stdio)',
    nativeBinary: 'grok',
    nativeArgs: ['agent', 'stdio'],
    nativeEnv: { GROK_OAUTH2_REFERRER: 'spark-lance' },
    adapterBinaries: []
  },
  codex: {
    id: 'codex',
    name: 'Codex',
    description: 'OpenAI Codex CLI bridged through the official ACP adapter',
    transportNote: 'ACP via @agentclientprotocol/codex-acp',
    nativeBinary: 'codex',
    nativeArgs: [],
    nativeEnv: {},
    adapterBinaries: ['codex-acp'],
    bridge: {
      name: '@agentclientprotocol/codex-acp',
      version: '2.13.1-preview.16',
      omitOptional: true
    },
    previousBridgeVersion: '2.13.0'
  },
  pi: {
    id: 'pi',
    name: 'Pi',
    description: 'Pi coding agent bridged through pi-acp',
    transportNote: 'ACP via pi-acp',
    nativeBinary: 'pi',
    nativeArgs: [],
    nativeEnv: {},
    adapterBinaries: ['pi-acp'],
    bridge: { name: 'pi-acp', version: '0.0.36' }
  },
  claude: {
    id: 'claude',
    name: 'Claude Code',
    description: 'Anthropic Claude Code bridged through official ACP adapter',
    transportNote: 'ACP via @agentclientprotocol/claude-agent-acp',
    nativeBinary: 'claude',
    nativeArgs: [],
    nativeEnv: {},
    adapterBinaries: ['claude-agent-acp', 'claude-code-acp'],
    bridge: { name: '@agentclientprotocol/claude-agent-acp', version: '0.116.0' }
  }
}

export interface AcpProviderOverride {
  readonly enabled: boolean
  readonly customCommand: string
  readonly customArgs: ReadonlyArray<string>
  readonly displayName: string
  readonly accent: AcpProviderAccent
  readonly environment: ReadonlyArray<StoredEnvironmentVariable>
  readonly models: ReadonlyArray<AcpProviderModelPreference>
}

interface StoredEnvironmentVariable {
  readonly name: string
  readonly secret: boolean
  readonly value: string
}

interface ProviderSecretStorage {
  readonly encrypt: (value: string) => string
  readonly decrypt: (value: string) => string
}

export const DEFAULT_OVERRIDE: AcpProviderOverride = {
  enabled: true,
  customCommand: '',
  customArgs: [],
  displayName: '',
  accent: 'neutral',
  environment: [],
  models: []
}

export interface PersistedAcpSettings {
  defaultProviderId: AcpProviderId | null
  overrides: Partial<Record<AcpProviderId, AcpProviderOverride>>
}

export interface AcpLaunchSpec {
  readonly providerId: AcpProviderId
  readonly providerName: string
  readonly command: string
  readonly args: ReadonlyArray<string>
  readonly env: NodeJS.ProcessEnv
  readonly redact?: (message: string) => string
}

export interface AcpProviderDetectionDeps {
  readonly resolveBinary?: (command: string, envPath: string) => string | null
  readonly readVersion?: (binaryPath: string, env: NodeJS.ProcessEnv) => Promise<string | null>
  readonly toolsDirectory?: string
  readonly installBridge?: typeof installManagedBridge
  readonly development?: boolean
  readonly secretStorage?: ProviderSecretStorage
}

export interface AcpProviderCatalog {
  readonly defaultProviderId: AcpProviderId | null
  readonly providers: ReadonlyArray<AcpProviderStatusDto>
  readonly availableProviders: ReadonlyArray<Pick<AcpProviderStatusDto, 'id' | 'name'>>
}

function isProviderId(value: unknown): value is AcpProviderId {
  return PROVIDER_ORDER.some((id) => id === value)
}

function collectNvmBinDirs(home: string): Array<string> {
  try {
    const versionsDir = join(home, '.nvm', 'versions', 'node')
    const entries = readdirSync(versionsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()
      .reverse()
    return entries.map((version) => join(versionsDir, version, 'bin'))
  } catch {
    return []
  }
}

export function buildAugmentedEnv(baseEnv: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const home = homedir()
  const separator = process.platform === 'win32' ? ';' : ':'
  const existing = (baseEnv['PATH'] ?? '').split(separator).filter((segment) => segment.length > 0)
  const candidates =
    process.platform === 'win32'
      ? existing
      : [
          ...existing,
          join(home, '.grok', 'bin'),
          join(home, '.opencode', 'bin'),
          join(home, '.antigravity', 'bin'),
          join(home, '.local', 'bin'),
          join(home, 'Library', 'pnpm'),
          ...collectNvmBinDirs(home),
          '/opt/homebrew/bin',
          '/usr/local/bin',
          '/usr/bin',
          '/bin',
          '/usr/sbin',
          '/sbin'
        ]

  const unique: Array<string> = []
  const seen = new Set<string>()
  for (const dir of candidates) {
    if (!seen.has(dir)) {
      seen.add(dir)
      unique.push(dir)
    }
  }

  return {
    ...baseEnv,
    PATH: unique.join(separator)
  }
}

function isExecutable(filePath: string): boolean {
  try {
    accessSync(filePath, process.platform === 'win32' ? constants.F_OK : constants.X_OK)
    return true
  } catch {
    return false
  }
}

export function defaultResolveBinary(command: string, envPath: string): string | null {
  const trimmed = command.trim()
  if (trimmed.length === 0) {
    return null
  }
  if (isAbsolute(trimmed) || trimmed.includes('/')) {
    return isExecutable(trimmed) ? trimmed : null
  }
  const separator = process.platform === 'win32' ? ';' : ':'
  const dirs = envPath.split(separator).filter((segment) => segment.length > 0)
  const extensions =
    process.platform === 'win32' ? (process.env['PATHEXT'] ?? '.EXE;.CMD;.BAT').split(';') : ['']

  for (const dir of dirs) {
    for (const ext of extensions) {
      const candidate = join(dir, `${trimmed}${ext}`)
      if (isExecutable(candidate)) {
        return candidate
      }
    }
  }
  return null
}

async function defaultReadVersion(
  binaryPath: string,
  env: NodeJS.ProcessEnv
): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync(binaryPath, ['--version'], {
      env,
      timeout: 2500,
      maxBuffer: 64 * 1024
    })
    const firstLine = stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.length > 0)
    return firstLine ?? null
  } catch {
    return null
  }
}

function isEnvironmentName(name: string): boolean {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name)
}

function readEnvironment(raw: unknown): Array<StoredEnvironmentVariable> {
  if (!Array.isArray(raw)) {
    return []
  }
  return raw.filter(
    (entry: unknown): entry is StoredEnvironmentVariable =>
      typeof entry === 'object' &&
      entry !== null &&
      'name' in entry &&
      'secret' in entry &&
      'value' in entry &&
      typeof entry.name === 'string' &&
      isEnvironmentName(entry.name) &&
      typeof entry.secret === 'boolean' &&
      typeof entry.value === 'string' &&
      !entry.value.includes('\0')
  )
}

function readModelPreferences(raw: unknown): Array<AcpProviderModelPreference> {
  if (!Array.isArray(raw)) {
    return []
  }
  return raw.filter(
    (entry: unknown): entry is AcpProviderModelPreference =>
      typeof entry === 'object' &&
      entry !== null &&
      'id' in entry &&
      'favorite' in entry &&
      'hidden' in entry &&
      typeof entry.id === 'string' &&
      entry.id.length > 0 &&
      typeof entry.favorite === 'boolean' &&
      typeof entry.hidden === 'boolean'
  )
}

function readAccent(raw: unknown): AcpProviderAccent {
  switch (raw) {
    case 'blue':
    case 'violet':
    case 'green':
    case 'amber':
    case 'rose':
      return raw
    default:
      return 'neutral'
  }
}

export function loadLegacySettings(filePath: string): PersistedAcpSettings {
  try {
    const parsed: unknown = JSON.parse(readFileSync(filePath, 'utf8'))
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return { defaultProviderId: null, overrides: {} }
    }
    const rawDefault = 'defaultProviderId' in parsed ? parsed.defaultProviderId : null
    const defaultProviderId = isProviderId(rawDefault) ? rawDefault : null
    const rawOverrides =
      'overrides' in parsed &&
      typeof parsed.overrides === 'object' &&
      parsed.overrides !== null &&
      !Array.isArray(parsed.overrides)
        ? parsed.overrides
        : null

    const overrides: Partial<Record<AcpProviderId, AcpProviderOverride>> = {}
    for (const id of PROVIDER_ORDER) {
      const entry: unknown =
        rawOverrides !== null ? Object.getOwnPropertyDescriptor(rawOverrides, id)?.value : null
      if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
        continue
      }
      const enabled =
        'enabled' in entry && typeof entry.enabled === 'boolean' ? entry.enabled : true
      const customCommand =
        'customCommand' in entry && typeof entry.customCommand === 'string'
          ? entry.customCommand.trim()
          : ''
      const customArgs =
        'customArgs' in entry && Array.isArray(entry.customArgs)
          ? entry.customArgs.filter((item): item is string => typeof item === 'string')
          : []
      overrides[id] = {
        enabled,
        customCommand,
        customArgs,
        displayName:
          'displayName' in entry && typeof entry.displayName === 'string'
            ? entry.displayName.trim().slice(0, 64)
            : '',
        accent: readAccent('accent' in entry ? entry.accent : undefined),
        environment: readEnvironment('environment' in entry ? entry.environment : undefined),
        models: readModelPreferences('models' in entry ? entry.models : undefined)
      }
    }
    return { defaultProviderId, overrides }
  } catch {
    return { defaultProviderId: null, overrides: {} }
  }
}

export interface ProviderSettingsRepository {
  readonly providers: PersistedAcpSettings
  writeProviders(settings: PersistedAcpSettings): void
}

export class AcpProviderStore {
  private readonly repository: ProviderSettingsRepository
  private readonly toolsDirectory: string
  private readonly development: boolean
  private readonly secretStorage?: ProviderSecretStorage
  private readonly installManagedBridge: typeof installManagedBridge
  private readonly resolveBinary: (command: string, envPath: string) => string | null
  private readonly readVersion: (
    binaryPath: string,
    env: NodeJS.ProcessEnv
  ) => Promise<string | null>
  private readonly versionCache = new Map<string, string | null>()
  private readonly installations = new Map<AcpProviderId, Promise<void>>()
  private get settings(): PersistedAcpSettings {
    return this.repository.providers
  }

  constructor(repository: ProviderSettingsRepository, deps?: AcpProviderDetectionDeps) {
    this.repository = repository
    this.toolsDirectory = deps?.toolsDirectory ?? join(resolveSparkLanceHome(), 'tools')
    this.development = deps?.development ?? false
    this.secretStorage = deps?.secretStorage
    this.installManagedBridge = deps?.installBridge ?? installManagedBridge
    this.resolveBinary = deps?.resolveBinary ?? defaultResolveBinary
    this.readVersion = deps?.readVersion ?? defaultReadVersion
  }

  private persist(settings: PersistedAcpSettings): void {
    this.repository.writeProviders(settings)
  }

  async addProvider(id: AcpProviderId): Promise<void> {
    if (this.settings.overrides[id]) {
      return
    }
    const override = DEFAULT_OVERRIDE
    const env = buildAugmentedEnv()
    const provider = await this.inspectProvider(id, override, env)
    if (provider.availability === 'needs_bridge' || provider.canUpdateBridge) {
      await this.ensureBridgeInstalled(id, env)
    }
    if (this.settings.overrides[id]) {
      return
    }
    this.persist({
      ...this.settings,
      overrides: {
        ...this.settings.overrides,
        [id]: override
      }
    })
  }

  canClearBridge(id: AcpProviderId): boolean {
    return this.development && PROVIDER_PRESETS[id].bridge !== undefined
  }

  removeProvider(id: AcpProviderId, clearBridge = false): void {
    if (clearBridge) {
      if (!this.canClearBridge(id)) {
        throw new Error('Clearing the managed bridge is only available in development.')
      }
      if (this.installations.has(id)) {
        throw new Error('Wait for bridge installation to finish before removing it.')
      }
    }
    const overrides = { ...this.settings.overrides }
    delete overrides[id]
    this.persist({
      defaultProviderId:
        this.settings.defaultProviderId === id ? null : this.settings.defaultProviderId,
      overrides
    })
    if (clearBridge) {
      rmSync(join(this.toolsDirectory, id), { recursive: true, force: true })
    }
  }

  private bridgeInstaller(envPath: string, nodePath: string | null) {
    const npmPath = this.resolveBinary('npm', envPath)
    return npmPath && nodePath ? npmInstallCommand(npmPath, nodePath) : null
  }

  async installBridge(id: AcpProviderId): Promise<void> {
    const override = this.settings.overrides[id]
    if (!override) {
      throw new Error('Add the provider before setting it up.')
    }
    const env = buildAugmentedEnv()
    env['PATH'] = this.providerPath(override, env)
    return this.ensureBridgeInstalled(id, env)
  }

  private async ensureBridgeInstalled(id: AcpProviderId, env: NodeJS.ProcessEnv): Promise<void> {
    const running = this.installations.get(id)
    if (running) {
      return running
    }
    const preset = PROVIDER_PRESETS[id]
    if (!preset.bridge) {
      throw new Error('This provider does not require an ACP bridge.')
    }
    const envPath = env['PATH'] ?? ''
    if (!this.resolveBinary(preset.nativeBinary, envPath)) {
      throw new Error(`Install ${preset.name} and refresh the provider list first.`)
    }
    const npm = this.bridgeInstaller(envPath, this.resolveBinary('node', envPath))
    if (!npm) {
      throw new Error('Node.js and npm must be available on PATH to install the bridge.')
    }
    const providerDirectory = join(this.toolsDirectory, id)
    const prefix = join(providerDirectory, preset.bridge.version)
    const cacheDirectory = this.development ? join(providerDirectory, '.npm-cache') : undefined
    const install = this.installManagedBridge(
      prefix,
      preset.bridge,
      npm,
      env,
      cacheDirectory
    ).finally(() => {
      this.installations.delete(id)
    })
    this.installations.set(id, install)
    return install
  }

  private async getCachedVersion(
    binaryPath: string | null,
    env: NodeJS.ProcessEnv
  ): Promise<string | null> {
    if (!binaryPath) {
      return null
    }
    if (this.versionCache.has(binaryPath)) {
      return this.versionCache.get(binaryPath) ?? null
    }
    const version = await this.readVersion(binaryPath, env)
    this.versionCache.set(binaryPath, version)
    return version
  }

  clearVersionCache(): void {
    this.versionCache.clear()
  }

  private providerPath(override: AcpProviderOverride, env: NodeJS.ProcessEnv): string {
    return (
      override.environment.find(({ name, secret }) => name === 'PATH' && !secret)?.value ??
      env['PATH'] ??
      ''
    )
  }

  private updateEnvironment(
    input: ReadonlyArray<AcpProviderEnvironment>,
    current: ReadonlyArray<StoredEnvironmentVariable>
  ): Array<StoredEnvironmentVariable> {
    const seen = new Set<string>()
    return input.map(({ name, value, secret }) => {
      if (!isEnvironmentName(name) || (name.toUpperCase() === 'PATH' && name !== 'PATH')) {
        throw new Error('Use a valid environment variable name. Write PATH in uppercase.')
      }
      if (seen.has(name.toUpperCase())) {
        throw new Error(`Environment variable ${name} appears more than once.`)
      }
      seen.add(name.toUpperCase())
      if (name === 'PATH' && secret) {
        throw new Error('PATH must be visible so Spark Lance can find the executable.')
      }
      if (!secret && value !== null && !value.includes('\0')) {
        return { name, value, secret }
      }
      if (secret && value === null) {
        const stored = current.find((entry) => entry.secret && entry.name === name)
        if (stored) {
          return stored
        }
      }
      if (secret && value && !value.includes('\0')) {
        if (!this.secretStorage) {
          throw new Error('System encryption is unavailable for provider secrets.')
        }
        return { name, value: this.secretStorage.encrypt(value), secret }
      }
      throw new Error(`Enter a valid value for ${name}.`)
    })
  }

  private async inspectProvider(
    id: AcpProviderId,
    override: AcpProviderOverride,
    env: NodeJS.ProcessEnv
  ): Promise<AcpProviderStatusDto> {
    const preset = PROVIDER_PRESETS[id]
    const envPath = this.providerPath(override, env)

    const detectedBinaryPath = this.resolveBinary(preset.nativeBinary, envPath)
    const detectedVersion = await this.getCachedVersion(detectedBinaryPath, env)
    const nodePath = preset.bridge ? this.resolveBinary('node', envPath) : null
    const bridge = detectedBinaryPath && nodePath ? preset.bridge : undefined
    const currentEntry = bridge
      ? managedBridgeEntry(join(this.toolsDirectory, id, bridge.version), bridge)
      : null
    const previousEntry =
      !currentEntry && bridge && preset.previousBridgeVersion
        ? managedBridgeEntry(join(this.toolsDirectory, id, preset.previousBridgeVersion), bridge)
        : null
    const managedEntry = currentEntry ?? previousEntry
    const adapterBinaryPath =
      managedEntry ??
      preset.adapterBinaries
        .map((adapter) => this.resolveBinary(adapter, envPath))
        .find((adapter) => adapter !== null) ??
      null

    let availability: AcpProviderAvailability = 'missing'
    let resolvedCommand: string | null = null
    let managedPrefix: Array<string> = []

    if (override.customCommand.length > 0) {
      const resolvedCustom = this.resolveBinary(override.customCommand, envPath)
      if (resolvedCustom) {
        availability = 'ready'
        resolvedCommand = resolvedCustom
      }
    } else if (!preset.bridge) {
      if (detectedBinaryPath) {
        availability = 'ready'
        resolvedCommand = detectedBinaryPath
      }
    } else if (managedEntry && nodePath) {
      availability = 'ready'
      resolvedCommand = nodePath
      managedPrefix = [managedEntry]
    } else if (adapterBinaryPath) {
      availability = 'ready'
      resolvedCommand = adapterBinaryPath
    } else if (detectedBinaryPath) {
      availability = 'needs_bridge'
    }

    return {
      id,
      name: override.displayName || preset.name,
      presetName: preset.name,
      displayName: override.displayName,
      accent: override.accent,
      description: preset.description,
      transportNote: preset.transportNote,
      availability,
      detectedBinaryPath,
      detectedVersion,
      adapterBinaryPath,
      canClearBridge: this.canClearBridge(id),
      canInstallBridge:
        availability === 'needs_bridge' && this.bridgeInstaller(envPath, nodePath) !== null,
      canUpdateBridge:
        !override.customCommand &&
        previousEntry !== null &&
        this.bridgeInstaller(envPath, nodePath) !== null,
      resolvedCommand,
      resolvedArgs: resolvedCommand
        ? [
            ...managedPrefix,
            ...(override.customArgs.length > 0 ? override.customArgs : preset.nativeArgs)
          ]
        : [],
      enabled: override.enabled,
      isDefault: false,
      customCommand: override.customCommand,
      customArgs: [...override.customArgs],
      environment: override.environment.map(({ name, secret, value }) => ({
        name,
        secret,
        value: secret ? null : value
      })),
      models: [...override.models]
    }
  }

  async listCatalog(): Promise<AcpProviderCatalog> {
    const env = buildAugmentedEnv()
    const settings = this.settings
    const statuses = await Promise.all(
      PROVIDER_ORDER.flatMap((id) => {
        const override = settings.overrides[id]
        return override ? [this.inspectProvider(id, override, env)] : []
      })
    )

    const ready = statuses.filter((item) => item.enabled && item.availability === 'ready')
    const effectiveDefault =
      ready.find((item) => item.id === settings.defaultProviderId)?.id ?? ready[0]?.id ?? null

    return {
      defaultProviderId: effectiveDefault,
      providers: statuses.map((item) => ({
        ...item,
        isDefault: item.id === effectiveDefault
      })),
      availableProviders: PROVIDER_ORDER.flatMap((id) =>
        settings.overrides[id] ? [] : [{ id, name: PROVIDER_PRESETS[id].name }]
      )
    }
  }

  setDefaultProvider(id: AcpProviderId): AcpProviderId | null {
    const override = this.settings.overrides[id]
    if (!override) {
      throw new Error('Add the provider before setting it as default.')
    }
    this.persist({
      ...this.settings,
      defaultProviderId: id,
      overrides: {
        ...this.settings.overrides,
        [id]: { ...override, enabled: true }
      }
    })
    return id
  }

  async updateProviderConfig(input: {
    readonly id: AcpProviderId
    readonly enabled?: boolean
    readonly customCommand?: string
    readonly customArgs?: ReadonlyArray<string>
    readonly displayName?: string
    readonly accent?: AcpProviderAccent
    readonly environment?: ReadonlyArray<AcpProviderEnvironment>
    readonly models?: ReadonlyArray<AcpProviderModelPreference>
  }): Promise<AcpProviderStatusDto> {
    const current = this.settings.overrides[input.id]
    if (!current) {
      throw new Error('Add the provider before changing its settings.')
    }
    const next: AcpProviderOverride = {
      enabled: input.enabled ?? current.enabled,
      customCommand:
        input.customCommand !== undefined ? input.customCommand.trim() : current.customCommand,
      customArgs:
        input.customArgs !== undefined
          ? input.customArgs.filter((arg) => arg.length > 0)
          : current.customArgs,
      displayName: input.displayName?.trim() ?? current.displayName,
      accent: input.accent ?? current.accent,
      environment: input.environment
        ? this.updateEnvironment(input.environment, current.environment)
        : current.environment,
      models: input.models
        ? [...new Map(input.models.map((model) => [model.id, model])).values()]
        : current.models
    }

    const nextDefault =
      !next.enabled && this.settings.defaultProviderId === input.id
        ? null
        : this.settings.defaultProviderId

    this.persist({
      defaultProviderId: nextDefault,
      overrides: {
        ...this.settings.overrides,
        [input.id]: next
      }
    })
    const catalog = await this.listCatalog()
    const updated = catalog.providers.find((item) => item.id === input.id)
    if (!updated) {
      throw new Error(`Unknown ACP provider: ${input.id}`)
    }
    return updated
  }

  async resolveLaunchSpec(requestedId?: AcpProviderId): Promise<AcpLaunchSpec | null> {
    const settings = this.settings
    const catalog = await this.listCatalog()
    const targetId = requestedId ?? catalog.defaultProviderId
    if (!targetId) {
      return null
    }
    const status = catalog.providers.find((item) => item.id === targetId)
    const override = settings.overrides[targetId]
    if (!status || !override || !override.enabled || !status.resolvedCommand) {
      return null
    }
    const preset = PROVIDER_PRESETS[targetId]
    const env = buildAugmentedEnv()
    for (const [key, value] of Object.entries(preset.nativeEnv)) {
      env[key] = value
    }
    const secrets: Array<string> = []
    for (const variable of override.environment) {
      let value = variable.value
      if (variable.secret) {
        try {
          if (!this.secretStorage) {
            throw new Error('System encryption is unavailable.')
          }
          value = this.secretStorage.decrypt(value)
        } catch {
          throw new Error(
            `Could not unlock ${variable.name}. Check system storage or replace the value in Provider settings.`
          )
        }
        secrets.push(value)
      }
      if (process.platform === 'win32') {
        for (const key of Object.keys(env)) {
          if (key !== variable.name && key.toUpperCase() === variable.name.toUpperCase()) {
            delete env[key]
          }
        }
      }
      env[variable.name] = value
    }
    if (targetId === 'codex' && !status.customCommand && status.detectedBinaryPath) {
      env['CODEX_PATH'] ??= status.detectedBinaryPath
    }
    if (
      targetId === 'claude' &&
      status.detectedBinaryPath &&
      status.resolvedArgs[0] === status.adapterBinaryPath
    ) {
      env['CLAUDE_CODE_EXECUTABLE'] ??= status.detectedBinaryPath
    }
    return {
      providerId: status.id,
      providerName: status.name,
      command: status.resolvedCommand,
      args: status.resolvedArgs,
      env,
      redact:
        secrets.length > 0
          ? (message) =>
              secrets.reduce(
                (text, secret) => (secret ? text.replaceAll(secret, '[redacted]') : text),
                message
              )
          : undefined
    }
  }
}
