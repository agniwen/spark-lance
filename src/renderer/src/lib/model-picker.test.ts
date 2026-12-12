import { expect, test } from 'bun:test'
import type { AcpConfigOptionDto } from '../../../shared/contract'
import {
  choiceName,
  composerOptions,
  effortIndex,
  effortPosition,
  reachedEffort
} from './model-picker'

function option(kind: AcpConfigOptionDto['kind'], ...values: Array<string>): AcpConfigOptionDto {
  return {
    id: kind,
    name: kind,
    kind,
    currentValue: values[0] ?? '',
    options: values.map((value) => ({ value, name: value.toUpperCase() }))
  }
}

test('model preferences order visible choices without losing the current model name', () => {
  const model = option('model', 'a', 'b', 'c', 'd', 'e')
  const { models } = composerOptions(
    [model],
    [
      { id: 'd', hidden: false, favorite: false },
      { id: 'a', hidden: true, favorite: true },
      { id: 'c', hidden: false, favorite: true }
    ]
  )
  expect(models.map((item) => item.value)).toEqual(['c', 'd', 'b', 'e'])
  expect(choiceName(model)).toEqual('A')
  expect(model.options.map((item) => item.value)).toEqual(['a', 'b', 'c', 'd', 'e'])
})

test('only reorder recognized effort levels and preserve their original ACP values', () => {
  const effort = option('thought_level', 'extra-high', 'medium', 'Low', 'max', 'high')
  const { effort: ordered } = composerOptions([effort])
  expect(ordered?.options.map((item) => item.value)).toEqual([
    'Low',
    'medium',
    'high',
    'extra-high',
    'max'
  ])
  expect(ordered?.currentValue).toEqual('extra-high')
  expect(effort.options[0].value).toEqual('extra-high')
  const custom = option('thought_level', 'auto', 'high', 'low')
  expect(composerOptions([custom]).effort?.options.map(({ value }) => value)).toEqual([
    'auto',
    'high',
    'low'
  ])
  expect(choiceName({ ...custom, currentValue: 'legacy' })).toEqual('legacy')
})

test('reasoning levels have compact labels without changing provider IDs or values', () => {
  const raw = option('thought_level', 'off', 'low', 'medium', 'high', 'xhigh')
  const { effort, mode, more } = composerOptions([
    {
      ...raw,
      currentValue: 'medium',
      name: 'Thinking',
      options: raw.options.map(({ value }) => ({ value, name: `Thinking: ${value}` }))
    }
  ])
  expect(mode).toEqual(undefined)
  expect(more).toEqual([])
  expect(effort?.name).toEqual('Reasoning effort')
  expect(effort && choiceName(effort)).toEqual('Medium')
  expect(effort?.options.at(-1)).toEqual({ value: 'xhigh', name: 'Extra High' })
  expect(effort?.options.map(({ value }) => value)).toEqual(raw.options.map(({ value }) => value))
})

test('pointer input commits the nearest effort and keyboard adjustments take a full step', () => {
  expect(effortIndex(1.49, 3, 'drag')).toEqual(1)
  expect(effortIndex(1.5, 1, 'drag')).toEqual(2)
  expect(effortIndex(0.85, 3, 'track-press')).toEqual(1)
  expect(effortIndex(2.001, 2, 'step-key')).toEqual(3)
  expect(effortIndex(1.999, 2, 'accessibility-adjust')).toEqual(1)
  expect(effortIndex(4, 2, 'step-key')).toEqual(4)
  expect(effortIndex(0, 3, 'step-key')).toEqual(0)
})

test('effort detents above High preserve continuous motion and the selected level', () => {
  expect(effortPosition(2.1, 2)).toEqual(2.1)
  expect(effortPosition(3.1, -1)).toEqual(3.1)
  expect(effortPosition(3.1, 2) < 3.05).toEqual(true)
  expect(effortPosition(2.9, 2) > 2.95).toEqual(true)
  const positions = Array.from({ length: 601 }, (_, i) => i / 100)
  const slider = positions.map((position) => effortPosition(position, 2))
  expect(slider.map(Math.round)).toEqual(positions.map(Math.round))
  expect(slider.every((value, i) => i === 0 || value > slider[i - 1])).toEqual(true)
})

test('feedback follows the first label change in either direction without boundary chatter', () => {
  let stop = { index: 2 }
  const drag = (position: number) => {
    stop = reachedEffort(position, stop)
    return stop.index
  }
  expect([2.49, 2.5, 2.48, 2.51, 3, 3.51, 3.47, 3.9, 4].map(drag)).toEqual([
    2, 3, 3, 3, 3, 4, 4, 4, 4
  ])
  expect([3.49, 3.52, 3, 2.49, 2.51, 2.6].map(drag)).toEqual([3, 3, 3, 2, 2, 3])
})

test('hide collaboration mode without removing approval controls or unrelated settings', () => {
  const approval = option('mode', 'auto-review', 'full-access')
  const plan = option('other', 'default', 'plan')
  const other = option('other', 'on', 'off')
  for (const collaboration of [
    { ...plan, id: 'collaboration_mode' },
    { ...plan, id: 'collaboration-mode' },
    { ...plan, name: 'Collaboration mode' }
  ]) {
    expect(composerOptions([collaboration]).more).toEqual([])
    const settings = composerOptions([collaboration, approval, other])
    expect(settings.more).toEqual([other])
    expect(settings.mode).toEqual(approval)
  }
})

test('a new config replaces the previous capabilities without dropping additional settings', () => {
  const model = option('model', 'a', 'b')
  const effort = option('thought_level', 'low', 'medium', 'high')
  const speed = option('speed', 'false', 'true')
  const mode = option('mode', 'plan', 'agent')
  const extra = { ...speed, id: 'another-speed' }
  const other = option('other', 'compact', 'full')
  const full = composerOptions([model, effort, speed, mode, extra, other])
  expect([full.model, full.effort?.id, full.speed?.id, full.mode]).toEqual([
    model,
    effort.id,
    speed.id,
    mode
  ])
  expect(full.speed?.options).toEqual([
    { value: 'false', name: 'Standard' },
    { value: 'true', name: 'Fast' }
  ])
  expect(full.more).toEqual([extra, other])
  const limited = composerOptions([{ ...model, currentValue: 'b' }, option('speed'), mode])
  expect([limited.effort, limited.speed, limited.mode, limited.more]).toEqual([
    undefined,
    undefined,
    mode,
    []
  ])
  const standalone = composerOptions([speed])
  expect([standalone.models, standalone.effort, standalone.speed]).toEqual([
    [],
    undefined,
    full.speed
  ])
})
