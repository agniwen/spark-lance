import { expect, test } from 'bun:test'
import {
  createDefaultSessionTiling,
  deserializeSessionLayout,
  serializeSessionLayout
} from './session-layout-codec'
import type { SessionTilingState } from './session-layout-codec'
import { addSessionPanel, chooseSessionPanel, panelChoices } from './session-panels'

const bounds = { width: 1400, height: 840, minWidth: 220, minHeight: 150, gap: 4 }

function restore(state: SessionTilingState) {
  return deserializeSessionLayout(serializeSessionLayout(state), state.activeId)
}

function choices(state: SessionTilingState, scratch = false) {
  return panelChoices(state.panels, scratch).map((option) => option.kind)
}

test('add splits first and choosing a type preserves the panel id, bounds and active panel', () => {
  const initial = createDefaultSessionTiling()
  const next = addSessionPanel(initial, 'one', 'new', false, bounds)
  expect(next.panels.get('one')?.kind).toEqual('new')
  expect(next.activeId).toEqual('one')
  expect(choices(next)).toEqual(['side-chat', 'diff', 'terminal'])
  const pending = restore(next)
  expect(pending.panels.get('one')?.kind).toEqual('new')
  const selected = chooseSessionPanel(pending, 'one', 'side-chat', false)
  expect(selected.tree === pending.tree).toEqual(true)
  expect(selected.panels.size).toEqual(2)
  expect(selected.panels.get('one')).toEqual({ kind: 'side-chat', title: 'Side Chat' })
  expect(restore(selected)).toEqual(selected)
  expect(chooseSessionPanel(selected, 'one', 'terminal', false)).toEqual(selected)
})

test('open pickers share availability and the last option opens directly', () => {
  const first = addSessionPanel(createDefaultSessionTiling(), 'one', 'new', false, bounds)
  const second = addSessionPanel(first, 'two', 'new', false, bounds)
  const terminal = chooseSessionPanel(second, 'one', 'terminal', false)
  expect(terminal.activeId).toEqual('one')
  expect(choices(terminal)).toEqual(['side-chat', 'diff'])
  expect(chooseSessionPanel(terminal, 'two', 'terminal', false)).toEqual(terminal)
  const both = restore(chooseSessionPanel(terminal, 'two', 'diff', false))
  expect(choices(both)).toEqual(['side-chat'])
  const chat = addSessionPanel(both, 'three', 'new', false, bounds)
  expect(chat.panels.get('three')?.kind).toEqual('side-chat')
  expect(addSessionPanel(chat, 'four', 'new', false, bounds).panels.get('four')?.kind).toEqual(
    'side-chat'
  )
})

test('scratch omits diff and goes straight to side chat when terminal is open', () => {
  const pending = addSessionPanel(createDefaultSessionTiling(), 'one', 'new', true, bounds)
  expect(choices(pending, true)).toEqual(['side-chat', 'terminal'])
  expect(chooseSessionPanel(pending, 'one', 'diff', true)).toEqual(pending)
  const terminal = chooseSessionPanel(pending, 'one', 'terminal', true)
  const next = addSessionPanel(terminal, 'two', 'new', true, bounds)
  expect(next.panels.get('two')?.kind).toEqual('side-chat')
})

test('direct actions bypass the picker and do not create duplicate or undersized panels', () => {
  const initial = createDefaultSessionTiling()
  const diff = addSessionPanel(initial, 'diff', 'diff', false, bounds)
  expect(choices(diff)).toEqual(['side-chat', 'terminal'])
  expect(addSessionPanel(diff, 'other', 'diff', false, bounds)).toEqual(diff)
  const chat = addSessionPanel(diff, 'chat', 'side-chat', false, bounds)
  expect(chat.panels.get('chat')?.kind).toEqual('side-chat')
  expect(
    addSessionPanel(initial, 'small', 'new', false, { ...bounds, width: 430, height: 300 })
  ).toEqual(initial)
})
