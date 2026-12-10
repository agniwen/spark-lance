import { expect, test } from 'bun:test'
import type { SessionConfigOption } from '@agentclientprotocol/sdk'
import { configOptionRequest, normalizeConfigOptions } from './config-options'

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
