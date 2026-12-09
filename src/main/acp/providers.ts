import { execFile } from 'node:child_process'
import { accessSync, constants, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'
import type {
  AcpProviderAvailability,
  AcpProviderId,
  AcpProviderStatusDto
} from '../../shared/contract'

const execFileAsync = promisify(execFile)

const PROVIDER_ORDER: ReadonlyArray<AcpProviderId> = ['grok', 'codex', 'pi', 'claude', 'custom']

interface ProviderPreset {
  readonly id: AcpProviderId
  readonly name: string
  readonly description: string
  readonly transportNote: string
  readonly defaultEnabled: boolean
  readonly nativeBinary: string | null
  readonly nativeArgs: ReadonlyArray<string>
  readonly nativeEnv: Readonly<Record<string, string>>
  readonly adapterBinaries: ReadonlyArray<string>
  readonly npxPackage: string | null
}

const PROVIDER_PRESETS: Record<AcpProviderId, ProviderPreset> = {
  grok: {
    id: 'grok',
    name: 'Grok',
    description: 'xAI Grok CLI via native ACP stdio transport',
    transportNote: 'Native ACP (grok agent stdio)',
    defaultEnabled: true,
    nativeBinary: 'grok',
    nativeArgs: ['agent', 'stdio'],
    nativeEnv: { GROK_OAUTH2_REFERRER: 'spark-lance' },
    adapterBinaries: [],
    npxPackage: null
  },
  codex: {
    id: 'codex',
    name: 'Codex',
    description: 'OpenAI Codex CLI bridged through Zed ACP adapter',
    transportNote: 'ACP via @zed-industries/codex-acp',
    defaultEnabled: true,
    nativeBinary: 'codex',
    nativeArgs: [],
    nativeEnv: {},
    adapterBinaries: ['codex-acp'],
    npxPackage: '@zed-industries/codex-acp'
  },
  pi: {
    id: 'pi',
    name: 'Pi',
    description: 'Pi coding agent bridged through pi-acp',
    transportNote: 'ACP via pi-acp',
    defaultEnabled: true,
    nativeBinary: 'pi',
    nativeArgs: [],
    nativeEnv: {},
    adapterBinaries: ['pi-acp'],
    npxPackage: 'pi-acp'
  },
  claude: {
    id: 'claude',
    name: 'Claude Code',
    description: 'Anthropic Claude Code bridged through official ACP adapter',
    transportNote: 'ACP via @agentclientprotocol/claude-agent-acp',
    defaultEnabled: true,
    nativeBinary: 'claude',
    nativeArgs: [],
    nativeEnv: {},
    adapterBinaries: ['claude-agent-acp', 'claude-code-acp'],
    npxPackage: '@agentclientprotocol/claude-agent-acp'
  },
  custom: {
    id: 'custom',
    name: 'Custom ACP',
    description: 'Any local binary or script implementing the Agent Client Protocol',
    transportNote: 'Custom stdio ACP command',
    defaultEnabled: false,
    nativeBinary: null,
    nativeArgs: [],
    nativeEnv: {},
    adapterBinaries: [],
    npxPackage: null
  }
}

export interface AcpProviderOverride {
  readonly enabled: boolean
  readonly customCommand: string
  readonly customArgs: ReadonlyArray<string>
}

interface PersistedAcpSettings {
  defaultProviderId: AcpProviderId | null
  overrides: Partial<Record<AcpProviderId, AcpProviderOverride>>
}

export interface AcpLaunchSpec {
  readonly providerId: AcpProviderId
  readonly providerName: string
  readonly command: string
  readonly args: ReadonlyArray<string>
  readonly env: NodeJS.ProcessEnv
}

export interface AcpProviderDetectionDeps {
  readonly resolveBinary?: (command: string, envPath: string) => string | null
  readonly readVersion?: (binaryPath: string, env: NodeJS.ProcessEnv) => Promise<string | null>
}

export interface AcpProviderCatalog {
  readonly defaultProviderId: AcpProviderId | null
  readonly providers: ReadonlyArray<AcpProviderStatusDto>
}

function isProviderId(value: unknown): value is AcpProviderId {
  return (
    value === 'grok' ||
    value === 'codex' ||
    value === 'pi' ||
    value === 'claude' ||
    value === 'custom'
  )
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

function defaultOverrideFor(id: AcpProviderId): AcpProviderOverride {
  return {
    enabled: PROVIDER_PRESETS[id].defaultEnabled,
    customCommand: '',
    customArgs: []
  }
}

function loadSettings(filePath: string): PersistedAcpSettings {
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
      const fallback = defaultOverrideFor(id)
      const enabled =
        'enabled' in entry && typeof entry.enabled === 'boolean' ? entry.enabled : fallback.enabled
      const customCommand =
        'customCommand' in entry && typeof entry.customCommand === 'string'
          ? entry.customCommand.trim()
          : ''
      const customArgs =
        'customArgs' in entry && Array.isArray(entry.customArgs)
          ? entry.customArgs.filter((item): item is string => typeof item === 'string')
          : []
      overrides[id] = { enabled, customCommand, customArgs }
    }
    return { defaultProviderId, overrides }
  } catch {
    return { defaultProviderId: null, overrides: {} }
  }
}

function saveSettings(filePath: string, settings: PersistedAcpSettings): void {
  try {
    mkdirSync(dirname(filePath), { recursive: true })
    writeFileSync(filePath, `${JSON.stringify(settings, null, 2)}\n`, 'utf8')
  } catch {
    // Non-fatal: failing to persist provider settings should not crash the host.
  }
}

export class AcpProviderStore {
  private readonly settingsPath: string
  private readonly resolveBinary: (command: string, envPath: string) => string | null
  private readonly readVersion: (
    binaryPath: string,
    env: NodeJS.ProcessEnv
  ) => Promise<string | null>
  private readonly versionCache = new Map<string, string | null>()
  private settings: PersistedAcpSettings

  constructor(settingsPath: string, deps?: AcpProviderDetectionDeps) {
    this.settingsPath = settingsPath
    this.resolveBinary = deps?.resolveBinary ?? defaultResolveBinary
    this.readVersion = deps?.readVersion ?? defaultReadVersion
    this.settings = loadSettings(settingsPath)
  }

  private getOverride(id: AcpProviderId): AcpProviderOverride {
    return this.settings.overrides[id] ?? defaultOverrideFor(id)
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

  private async inspectProvider(
    id: AcpProviderId,
    defaultProviderId: AcpProviderId | null,
    env: NodeJS.ProcessEnv
  ): Promise<AcpProviderStatusDto> {
    const preset = PROVIDER_PRESETS[id]
    const override = this.getOverride(id)
    const envPath = env['PATH'] ?? ''

    const detectedBinaryPath = preset.nativeBinary
      ? this.resolveBinary(preset.nativeBinary, envPath)
      : null
    const detectedVersion = await this.getCachedVersion(detectedBinaryPath, env)

    let adapterBinaryPath: string | null = null
    for (const adapter of preset.adapterBinaries) {
      const resolved = this.resolveBinary(adapter, envPath)
      if (resolved) {
        adapterBinaryPath = resolved
        break
      }
    }
    const bunxPath = preset.npxPackage ? this.resolveBinary('bunx', envPath) : null
    const npxPath = preset.npxPackage ? this.resolveBinary('npx', envPath) : null

    let availability: AcpProviderAvailability = 'missing'
    let resolvedCommand: string | null = null
    let resolvedArgs: Array<string> = []

    if (override.customCommand.length > 0) {
      const resolvedCustom = this.resolveBinary(override.customCommand, envPath)
      if (resolvedCustom) {
        availability = 'ready'
        resolvedCommand = resolvedCustom
        resolvedArgs =
          override.customArgs.length > 0 ? [...override.customArgs] : [...preset.nativeArgs]
      }
    } else if (id === 'grok') {
      if (detectedBinaryPath) {
        availability = 'ready'
        resolvedCommand = detectedBinaryPath
        resolvedArgs = [...preset.nativeArgs]
      }
    } else if (adapterBinaryPath) {
      availability = 'ready'
      resolvedCommand = adapterBinaryPath
      resolvedArgs = [...preset.nativeArgs]
    } else if (detectedBinaryPath && preset.npxPackage && (bunxPath || npxPath)) {
      availability = 'adapter_npx'
      if (bunxPath) {
        resolvedCommand = bunxPath
        resolvedArgs = [preset.npxPackage]
      } else {
        resolvedCommand = npxPath
        resolvedArgs = ['-y', preset.npxPackage]
      }
    }

    return {
      id,
      name: preset.name,
      description: preset.description,
      transportNote: preset.transportNote,
      availability,
      detectedBinaryPath,
      detectedVersion,
      adapterBinaryPath,
      resolvedCommand,
      resolvedArgs,
      enabled: override.enabled,
      isDefault: defaultProviderId === id,
      customCommand: override.customCommand,
      customArgs: [...override.customArgs]
    }
  }

  async listCatalog(): Promise<AcpProviderCatalog> {
    const env = buildAugmentedEnv()
    const statuses = await Promise.all(
      PROVIDER_ORDER.map((id) => this.inspectProvider(id, this.settings.defaultProviderId, env))
    )

    let effectiveDefault = this.settings.defaultProviderId
    const currentDefault = statuses.find(
      (item) => item.id === effectiveDefault && item.enabled && item.availability !== 'missing'
    )
    if (!currentDefault) {
      const firstReady = statuses.find((item) => item.enabled && item.availability !== 'missing')
      effectiveDefault = firstReady?.id ?? null
      if (effectiveDefault !== this.settings.defaultProviderId) {
        this.settings = { ...this.settings, defaultProviderId: effectiveDefault }
        saveSettings(this.settingsPath, this.settings)
      }
    }

    return {
      defaultProviderId: effectiveDefault,
      providers: statuses.map((item) => ({
        ...item,
        isDefault: item.id === effectiveDefault
      }))
    }
  }

  setDefaultProvider(id: AcpProviderId): AcpProviderId | null {
    const override = this.getOverride(id)
    this.settings = {
      ...this.settings,
      defaultProviderId: id,
      overrides: {
        ...this.settings.overrides,
        [id]: { ...override, enabled: true }
      }
    }
    saveSettings(this.settingsPath, this.settings)
    return this.settings.defaultProviderId
  }

  async updateProviderConfig(input: {
    readonly id: AcpProviderId
    readonly enabled?: boolean
    readonly customCommand?: string
    readonly customArgs?: ReadonlyArray<string>
  }): Promise<AcpProviderStatusDto> {
    const current = this.getOverride(input.id)
    const next: AcpProviderOverride = {
      enabled: input.enabled ?? current.enabled,
      customCommand:
        input.customCommand !== undefined ? input.customCommand.trim() : current.customCommand,
      customArgs:
        input.customArgs !== undefined
          ? input.customArgs.map((arg) => arg.trim()).filter((arg) => arg.length > 0)
          : current.customArgs
    }

    const nextDefault =
      !next.enabled && this.settings.defaultProviderId === input.id
        ? null
        : this.settings.defaultProviderId

    this.settings = {
      defaultProviderId: nextDefault,
      overrides: {
        ...this.settings.overrides,
        [input.id]: next
      }
    }
    saveSettings(this.settingsPath, this.settings)
    const catalog = await this.listCatalog()
    const updated = catalog.providers.find((item) => item.id === input.id)
    if (!updated) {
      throw new Error(`Unknown ACP provider: ${input.id}`)
    }
    return updated
  }

  async resolveLaunchSpec(requestedId?: AcpProviderId): Promise<AcpLaunchSpec | null> {
    const catalog = await this.listCatalog()
    const targetId = requestedId ?? catalog.defaultProviderId
    if (!targetId) {
      return null
    }
    const status = catalog.providers.find((item) => item.id === targetId)
    if (!status || !status.enabled || !status.resolvedCommand) {
      return null
    }
    const preset = PROVIDER_PRESETS[targetId]
    const env = buildAugmentedEnv()
    for (const [key, value] of Object.entries(preset.nativeEnv)) {
      env[key] = value
    }
    return {
      providerId: status.id,
      providerName: status.name,
      command: status.resolvedCommand,
      args: status.resolvedArgs,
      env
    }
  }
}
