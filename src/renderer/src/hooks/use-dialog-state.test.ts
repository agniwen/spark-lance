import { expect, test } from 'bun:test'
import { dialogReducer } from './use-dialog-state'

test('closing keeps the dialog target until the exit transition finishes', () => {
  const target = { title: 'A session name that wraps across lines' }
  const visible = dialogReducer(null, { type: 'show', target })
  const closing = dialogReducer(visible, { type: 'close' })
  expect(closing).toEqual({ open: false, target })
  expect(dialogReducer(closing, { type: 'closed' })).toEqual(null)
})

test('an interrupted exit cannot clear a newly opened dialog', () => {
  const closing = dialogReducer({ open: true, target: 'first' }, { type: 'close' })
  const reopened = dialogReducer(closing, { type: 'show', target: 'second' })
  expect(dialogReducer(reopened, { type: 'closed' })).toEqual({ open: true, target: 'second' })
})
