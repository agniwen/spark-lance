import type {
  SessionConfigOption,
  SessionConfigSelectGroup,
  SessionConfigSelectOption,
  SessionId,
  SessionModeState,
  SetSessionConfigOptionRequest
} from '@agentclientprotocol/sdk'
import type {
  AcpConfigOptionDto,
  AcpConfigOptionKind,
  AcpConfigSelectValueDto,
  AcpProviderId
} from '../../shared/contract'

// Older agents send modes separately and expect session/set_mode.
export const LEGACY_MODE_ID = 'spark-lance:legacy-mode'
export function sessionOptions(session: {
  configOptions?: Array<SessionConfigOption> | null
  modes?: SessionModeState | null
}): Array<SessionConfigOption> {
  const options = session.configOptions ?? []
  const modes = session.modes
  if (
    !modes?.availableModes.length ||
    options.some((item) => item.id === LEGACY_MODE_ID || classifyConfigOptionKind(item) === 'mode')
  ) {
    return options
  }
  return [
    ...options,
    {
      id: LEGACY_MODE_ID,
      type: 'select',
      name: 'Mode',
      category: 'mode',
      currentValue: modes.currentModeId,
      options: modes.availableModes.map(({ id, name, description }) => ({
        value: id,
        name,
        description
      }))
    }
  ]
}
export function replaceLegacyMode(options: Array<SessionConfigOption>, value: string) {
  return options.map((item) =>
    item.type === 'select' && item.id === LEGACY_MODE_ID ? { ...item, currentValue: value } : item
  )
}

const CODEX_SPEED_CONFIG_ID = 'codex-speed'
const CODEX_SPEED_MODES = [
  { id: 'fast-mode', name: 'Fast', value: 'fast' },
  { id: 'ultrafast-mode', name: 'Ultrafast', value: 'ultrafast' }
] as const
type CodexSpeedToggle = (typeof CODEX_SPEED_MODES)[number] & {
  readonly option: SessionConfigOption
  readonly enabled: boolean
  readonly description: string | null
}

// Codex ACP exposes mutually exclusive speed tiers as separate on/off options.
function codexSpeedToggles(options: ReadonlyArray<SessionConfigOption>) {
  return CODEX_SPEED_MODES.flatMap<CodexSpeedToggle>((mode) => {
    const option = options.find(({ id }) => id === mode.id)
    if (!option) {
      return []
    }
    if (option.type === 'boolean') {
      return [
        { ...mode, option, enabled: option.currentValue, description: option.description ?? null }
      ]
    }
    if (option.type === 'select') {
      const choices = flattenSelectOptions(option.options)
      const on = choices.find(({ value }) => value === 'on')
      if (choices.length === 2 && on && choices.some(({ value }) => value === 'off')) {
        return [
          {
            ...mode,
            option,
            enabled: option.currentValue === 'on',
            description: on.description ?? option.description ?? null
          }
        ]
      }
    }
    return []
  })
}

function classifyConfigOptionKind(option: SessionConfigOption): AcpConfigOptionKind {
  if (
    option.category === 'mode' ||
    option.category === 'model' ||
    option.category === 'thought_level' ||
    option.category === 'speed'
  ) {
    return option.category
  }
  if (option.id.toLowerCase() === 'mode') {
    return 'mode'
  }
  if (option.id.toLowerCase() === 'model') {
    return 'model'
  }
  const idLower = option.id.toLowerCase()
  const nameLower = option.name.toLowerCase()
  if (
    idLower.includes('reasoning') ||
    idLower.includes('effort') ||
    idLower.includes('thinking') ||
    idLower.includes('thought') ||
    nameLower.includes('reasoning') ||
    nameLower.includes('effort') ||
    nameLower.includes('thinking') ||
    nameLower.includes('thought')
  ) {
    return 'thought_level'
  }
  if (
    /^service[_-]?tier$/.test(idLower) ||
    nameLower.includes('service tier') ||
    idLower.includes('fast') ||
    idLower.includes('speed') ||
    nameLower.includes('fast') ||
    nameLower.includes('speed')
  ) {
    return 'speed'
  }
  return 'other'
}

function isSelectGroup(
  entry: SessionConfigSelectOption | SessionConfigSelectGroup
): entry is SessionConfigSelectGroup {
  return 'options' in entry && Array.isArray(entry.options)
}

function flattenSelectOptions(
  entries: ReadonlyArray<SessionConfigSelectOption | SessionConfigSelectGroup>
): Array<AcpConfigSelectValueDto> {
  const flat: Array<AcpConfigSelectValueDto> = []
  for (const entry of entries) {
    if (isSelectGroup(entry)) {
      for (const child of entry.options) {
        flat.push({
          value: child.value,
          name: child.name,
          description: child.description ?? null
        })
      }
    } else {
      flat.push({
        value: entry.value,
        name: entry.name,
        description: entry.description ?? null
      })
    }
  }
  return flat
}

export function normalizeConfigOptions(
  providerId: AcpProviderId,
  rawOptions: ReadonlyArray<SessionConfigOption>
): Array<AcpConfigOptionDto> {
  const speedToggles = providerId === 'codex' ? codexSpeedToggles(rawOptions) : []
  const normalized: Array<AcpConfigOptionDto> = []
  for (const option of rawOptions) {
    if (speedToggles.some((toggle) => toggle.option === option)) {
      continue
    }
    const kind = classifyConfigOptionKind(option)
    if (option.type === 'select') {
      normalized.push({
        id: option.id,
        name: option.name,
        kind,
        currentValue: option.currentValue,
        options: flattenSelectOptions(option.options)
      })
    } else if (option.type === 'boolean') {
      normalized.push({
        id: option.id,
        name: option.name,
        kind,
        currentValue: String(option.currentValue),
        options: [
          { value: 'false', name: 'Off' },
          { value: 'true', name: 'On' }
        ]
      })
    }
  }
  if (speedToggles.length > 0) {
    normalized.push({
      id: CODEX_SPEED_CONFIG_ID,
      name: 'Speed',
      kind: 'speed',
      currentValue: speedToggles.find((toggle) => toggle.enabled)?.value ?? 'standard',
      options: [
        { value: 'standard', name: 'Standard', description: 'Default speed' },
        ...speedToggles.map(({ value, name, description }) => ({ value, name, description }))
      ]
    })
  }
  return normalized
}

export function configOptionRequest(
  providerId: AcpProviderId,
  sessionId: SessionId,
  rawOptions: ReadonlyArray<SessionConfigOption>,
  configId: string,
  value: string
): SetSessionConfigOptionRequest | null {
  if (providerId === 'codex' && configId === CODEX_SPEED_CONFIG_ID) {
    const toggles = codexSpeedToggles(rawOptions)
    const enabled = value !== 'standard'
    const toggle = toggles.find((item) => (enabled ? item.value === value : item.enabled))
    if (!toggle) {
      return null
    }
    return toggle.option.type === 'boolean'
      ? { sessionId, configId: toggle.id, type: 'boolean', value: enabled }
      : { sessionId, configId: toggle.id, value: enabled ? 'on' : 'off' }
  }
  const option = rawOptions.find(({ id }) => id === configId)
  return option?.type === 'boolean'
    ? { sessionId, configId, type: 'boolean', value: value === 'true' }
    : { sessionId, configId, value }
}
