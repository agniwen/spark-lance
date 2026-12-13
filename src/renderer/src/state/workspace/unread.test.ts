import { expect, test } from 'bun:test'
import { applyUnreadEvent } from './unread'

test('a session stays unread until the last unread chat panel is read or closed', () => {
  const first = applyUnreadEvent(new Map(), {
    type: 'snapshot',
    replies: [
      { sessionId: 's', panelId: 'primary', turnId: 'p' },
      { sessionId: 's', panelId: 'side', turnId: 'q' },
      { sessionId: 'other', panelId: 'primary', turnId: 'r' }
    ]
  })
  const cleared = { type: 'change', sessionId: 's', panelId: 'primary', turnId: null } as const
  const side = applyUnreadEvent(first, cleared)
  expect(side.has('s')).toEqual(true)
  expect(side.get('s')?.get('side')).toEqual('q')
  expect(side.get('other') === first.get('other')).toEqual(true)
  const latest = applyUnreadEvent(side, { ...cleared, panelId: 'side', turnId: 'new' })
  expect(latest.get('s')?.get('side')).toEqual('new')
  expect(latest.get('s')?.size).toEqual(1)
  const read = applyUnreadEvent(latest, { ...cleared, panelId: 'side' })
  expect(read.has('s')).toEqual(false)
  expect(read.has('other')).toEqual(true)
  expect(applyUnreadEvent(read, { type: 'snapshot', replies: [] }).size).toEqual(0)
})
