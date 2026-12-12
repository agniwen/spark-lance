import type { AcpConfigOptionDto, AcpProviderModelPreference } from '../../../shared/contract'

const levels = [
  'None',
  'Off',
  'Minimal',
  'Low',
  'Medium',
  'High',
  'Extra',
  'Extra High',
  'Max',
  'Ultra',
  'Persistent'
]
const levelKeys = levels.map((level) => level.toLowerCase().replaceAll(' ', ''))

function levelIndex(value: string) {
  const key = value.toLowerCase().replaceAll(/[-_ ]/g, '')
  return levelKeys.indexOf(key === 'xhigh' ? 'extrahigh' : key)
}

function isCollaborationMode({ id, name }: AcpConfigOptionDto) {
  return [id, name].some((key) => /^collaboration[\s_-]*mode$/i.test(key.trim()))
}

export function effortPosition(position: number, high: number) {
  const nearest = Math.round(position)
  if (high < 0 || nearest <= high) {
    return position
  }
  // Slow down near the detent without moving the boundaries between levels.
  const offset = position - nearest
  const distance = 2 * Math.abs(offset)
  return position - 0.8 * offset * (1 - distance) ** 2 * (1 + 2 * distance)
}

export interface EffortStop {
  index: number
  boundary?: number
}

export function reachedEffort(position: number, previous: EffortStop): EffortStop {
  const index = Math.round(position)
  const boundary = Math.floor(position) + 0.5
  // Pulse on the first label change. Rearm once the pointer leaves this boundary.
  if (Math.abs(position - boundary) < 0.08) {
    if (previous.boundary === boundary) {
      return previous
    }
    if (index !== previous.index) {
      return { index, boundary }
    }
  }
  return { index }
}

export function effortIndex(position: number, current: number, reason: string) {
  if (reason === 'step-key' || reason === 'accessibility-adjust') {
    return position > current ? Math.ceil(position) : Math.floor(position)
  }
  return Math.round(position)
}

function orderedEffort(option: AcpConfigOptionDto) {
  const ranked = option.options.map((choice) => {
    const label = choice.name.replace(/^(?:thinking|reasoning(?: effort)?)\s*:\s*/i, '')
    const name = levels[levelIndex(label)] ?? (label || choice.name)
    return { choice: { ...choice, name }, rank: levelIndex(choice.value) }
  })
  if (ranked.every(({ rank }) => rank >= 0)) {
    ranked.sort((a, b) => a.rank - b.rank)
  }
  return {
    ...option,
    name: 'Reasoning effort',
    options: ranked.map(({ choice }) => choice)
  }
}

function speedControl(option: AcpConfigOptionDto) {
  const toggle =
    option.options.length === 2 &&
    option.options.every(({ value }) => /^(on|off|true|false)$/i.test(value))
  return {
    ...option,
    name: 'Speed',
    options: toggle
      ? option.options.map((choice) => ({
          ...choice,
          name: /^(on|true)$/i.test(choice.value) ? 'Fast' : 'Standard'
        }))
      : option.options
  }
}

export function composerOptions(
  options: ReadonlyArray<AcpConfigOptionDto>,
  preferences: ReadonlyArray<AcpProviderModelPreference> = []
) {
  const available = options.filter(
    (option) => option.options.length > 0 && !isCollaborationMode(option)
  )
  const model = available.find((option) => option.kind === 'model')
  const effort = available.find((option) => option.kind === 'thought_level')
  const speed = available.find((option) => option.kind === 'speed')
  const mode = available.find((option) => option.kind === 'mode')
  const more = available.filter(
    (option) => option !== model && option !== effort && option !== speed && option !== mode
  )
  const prefs = new Map(preferences.map((item, index) => [item.id, { ...item, index }]))
  const models = (model?.options ?? [])
    .filter((choice) => !prefs.get(choice.value)?.hidden)
    .sort((a, b) => {
      const left = prefs.get(a.value)
      const right = prefs.get(b.value)
      return (
        Number(!!right?.favorite) - Number(!!left?.favorite) ||
        (left?.index ?? prefs.size) - (right?.index ?? prefs.size)
      )
    })
  return {
    model,
    models,
    effort: effort && orderedEffort(effort),
    speed: speed && speedControl(speed),
    mode,
    more
  }
}

export function choiceName(option: AcpConfigOptionDto) {
  return (
    option.options.find((item) => item.value === option.currentValue)?.name ?? option.currentValue
  )
}
