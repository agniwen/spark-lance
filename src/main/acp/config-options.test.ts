import { expect, test } from 'bun:test'
import type { SessionConfigOption } from '@agentclientprotocol/sdk'
import {
  configOptionRequest,
  LEGACY_MODE_ID,
  normalizeConfigOptions,
  refreshSessionOptions,
  sessionOptions,
  replaceLegacyMode
} from './config-options'

const thinking = {
  type: 'select',
  id: 'thought_level',
  category: 'thought_level',
  name: 'Thinking',
  currentValue: 'medium',
  options: ['off', 'low', 'medium', 'high', 'xhigh'].map((value) => ({
    value,
    name: `Thinking: ${value}`
  }))
} satisfies SessionConfigOption

const thinkingModes = {
  currentModeId: 'high',
  availableModes: thinking.options.map(({ value: id, name }) => ({ id, name }))
}

test('Pi uses the native effort even if its legacy mode still reports the previous level', () => {
  const raw = sessionOptions({ configOptions: [thinking], modes: thinkingModes })
  expect(raw).toEqual([thinking])
  const [option] = normalizeConfigOptions('pi', raw)
  expect(option.currentValue).toEqual('medium')
  expect(configOptionRequest('pi', 's', raw, option.id, 'xhigh')).toEqual({
    sessionId: 's',
    configId: 'thought_level',
    value: 'xhigh'
  })
})

test('legacy thinking alone uses the effort picker but still writes via session/set_mode', () => {
  const raw = sessionOptions({ modes: thinkingModes })
  const [option] = normalizeConfigOptions('pi', raw)
  expect([option.id, option.kind]).toEqual([LEGACY_MODE_ID, 'thought_level'])
  expect(replaceLegacyMode(raw, 'medium')[0].currentValue).toEqual('medium')
  expect(refreshSessionOptions(raw, [thinking])).toEqual([thinking])
  expect(refreshSessionOptions([thinking], [])).toEqual([])
})

test('a native thought level takes precedence over a thinking mode alias, in either order', () => {
  const alias = { ...thinking, id: 'mode', category: 'mode', currentValue: 'high' }
  for (const options of [
    [alias, thinking],
    [thinking, alias]
  ]) {
    expect(normalizeConfigOptions('pi', options)).toEqual(normalizeConfigOptions('pi', [thinking]))
  }
  const fallback = normalizeConfigOptions('pi', [alias])
  expect(fallback.map(({ id, kind }) => [id, kind])).toEqual([['mode', 'thought_level']])
})

test('a model change can remove effort without removing the permission picker or leaving a stale level', () => {
  const modes = {
    currentModeId: 'ask',
    availableModes: [
      { id: 'ask', name: 'Ask' },
      { id: 'auto', name: 'Auto' }
    ]
  }
  const before = sessionOptions({ configOptions: [thinking], modes })
  const after = refreshSessionOptions(before, [])
  expect(
    normalizeConfigOptions('antigravity', after).map(({ kind, currentValue }) => [
      kind,
      currentValue
    ])
  ).toEqual([['mode', 'ask']])
  const nativeMode = {
    ...thinking,
    id: 'access',
    category: 'mode',
    name: 'Approvals',
    currentValue: 'ask',
    options: [{ value: 'ask', name: 'Ask' }]
  }
  expect(refreshSessionOptions(after, [nativeMode])).toEqual([nativeMode])
})

test('six harnesses use native picker IDs and keep independent modes through config refresh', () => {
  const model = {
    ...thinking,
    id: 'model',
    name: 'Model',
    category: 'model',
    currentValue: 'alpha',
    options: [{ value: 'alpha', name: 'Alpha' }]
  }
  const modes = {
    currentModeId: 'default',
    availableModes: [
      { id: 'default', name: 'Default' },
      { id: 'plan', name: 'Plan' }
    ]
  }
  for (const [provider, id] of [
    ['codex', 'reasoning_effort'],
    ['antigravity', 'thought_level'],
    ['claude', 'effort'],
    ['grok', 'reasoning_effort'],
    ['pi', 'thought_level'],
    ['opencode', 'effort']
  ] as const) {
    const effort = {
      ...thinking,
      id,
      name: 'Effort',
      options: thinking.options.map(({ value }) => ({ value, name: value }))
    }
    const configOptions = [model, effort]
    const mirror = {
      currentModeId: 'high',
      availableModes: effort.options.map(({ value, name }) => ({ id: value, name })).reverse()
    }
    expect(sessionOptions({ configOptions, modes: mirror })).toEqual(configOptions)
    const initial = sessionOptions({ configOptions, modes })
    const changed = refreshSessionOptions(initial, [model, { ...effort, currentValue: 'high' }])
    const options = normalizeConfigOptions(provider, changed)
    expect(options.map(({ kind }) => kind)).toEqual(['model', 'thought_level', 'mode'])
    expect(configOptionRequest(provider, 's', changed, options[1].id, 'low')).toEqual({
      sessionId: 's',
      configId: id,
      value: 'low'
    })
    expect(options[1].currentValue).toEqual('high')
    expect(options[2].currentValue).toEqual('default')
  }
})

const fast = {
  id: 'fast-mode',
  type: 'boolean',
  name: 'Fast mode',
  category: 'speed',
  currentValue: false
} satisfies SessionConfigOption

const ultrafast = {
  ...fast,
  id: 'ultrafast-mode',
  name: 'Ultrafast mode',
  currentValue: true
} satisfies SessionConfigOption

test('combines the Codex speed toggles and only exposes advertised tiers', () => {
  const [speed] = normalizeConfigOptions('codex', [ultrafast, fast])
  expect(speed?.currentValue).toEqual('ultrafast')
  expect(speed?.options.map(({ name }) => name)).toEqual(['Standard', 'Fast', 'Ultrafast'])
  expect(
    configOptionRequest('codex', 'session', [fast, ultrafast], 'codex-speed', 'standard')
  ).toEqual({
    sessionId: 'session',
    configId: 'ultrafast-mode',
    type: 'boolean',
    value: false
  })
  expect(configOptionRequest('codex', 'session', [fast, ultrafast], 'codex-speed', 'fast')).toEqual(
    {
      sessionId: 'session',
      configId: 'fast-mode',
      type: 'boolean',
      value: true
    }
  )
  expect(normalizeConfigOptions('codex', [fast])[0]?.options.map(({ name }) => name)).toEqual([
    'Standard',
    'Fast'
  ])
  expect(configOptionRequest('codex', 'session', [fast], 'codex-speed', 'ultrafast')).toEqual(null)
})

test('preserves native speed selects and supports Codex bridges that use string toggles', () => {
  const legacy = {
    id: 'fast-mode',
    name: 'Fast mode',
    type: 'select',
    currentValue: 'off',
    options: [
      { value: 'off', name: 'Off' },
      { value: 'on', name: 'On' }
    ]
  } satisfies SessionConfigOption
  expect(configOptionRequest('codex', 'session', [legacy], 'codex-speed', 'fast')).toEqual({
    sessionId: 'session',
    configId: 'fast-mode',
    value: 'on'
  })
  const tier = {
    ...legacy,
    id: 'service_tier',
    name: 'Service tier',
    options: [
      { value: 'default', name: 'Standard' },
      { value: 'ultrafast', name: 'Ultrafast' }
    ]
  } satisfies SessionConfigOption
  const [option] = normalizeConfigOptions('pi', [tier])
  expect(option?.kind).toEqual('speed')
  expect(option?.options.map(({ value }) => value)).toEqual(['default', 'ultrafast'])
})

test('legacy modes fill the picker only when the provider omits a native mode option', () => {
  const modes = {
    availableModes: [
      { id: 'ask', name: 'Ask' },
      { id: 'plan', name: 'Plan' }
    ],
    currentModeId: 'ask'
  }
  const options = sessionOptions({ modes })
  expect(normalizeConfigOptions('grok', options)[0].kind).toEqual('mode')
  expect(replaceLegacyMode(options, 'plan')[0].currentValue).toEqual('plan')
  const configOptions = [
    {
      id: 'access',
      category: 'mode',
      name: 'Mode',
      type: 'select',
      currentValue: 'ask',
      options: [{ value: 'ask', name: 'Ask' }]
    }
  ] satisfies Array<SessionConfigOption>
  expect(sessionOptions({ modes, configOptions })).toEqual(configOptions)
  expect(
    normalizeConfigOptions('pi', [
      { ...fast, id: 'verbose', category: 'other', name: 'Verbose' }
    ])[0].kind
  ).toEqual('other')
})
