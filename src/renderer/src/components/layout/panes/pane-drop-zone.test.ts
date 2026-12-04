import { expect, test } from 'bun:test'
import {
  chooseAddPanelDirection,
  computeDropPreview,
  computeDropZone,
  findGridDropTarget
} from './pane-drop-zone'

const rect = { left: 100, top: 40, width: 800, height: 600 }

test('drop previews stay inside the selected half of a resized target panel', () => {
  const narrow = { left: 40, top: 20, width: 220, height: 500 }
  expect(computeDropPreview(narrow, 'left')).toEqual({
    left: 43,
    top: 23,
    width: 104,
    height: 494
  })
  expect(computeDropPreview(narrow, 'right')).toEqual({
    left: 153,
    top: 23,
    width: 104,
    height: 494
  })
  expect(computeDropPreview(narrow, 'top')).toEqual({
    left: 43,
    top: 23,
    width: 214,
    height: 244
  })
  expect(computeDropPreview(narrow, 'bottom')).toEqual({
    left: 43,
    top: 273,
    width: 214,
    height: 244
  })
})

test('computeDropZone returns top and bottom near the vertical edges', () => {
  expect(computeDropZone(500, 100, rect)).toEqual('top')
  expect(computeDropZone(500, 560, rect)).toEqual('bottom')
})

test('computeDropZone returns left and right around the horizontal centerline', () => {
  expect(computeDropZone(250, 340, rect)).toEqual('left')
  expect(computeDropZone(750, 340, rect)).toEqual('right')
})

test('a tall panel recognizes a lower drop before its bottom edge band', () => {
  const tall = { left: 609, top: 4, width: 204, height: 706 }
  expect(computeDropZone(770, 438, tall)).toEqual('bottom')
  expect(computeDropZone(770, 276, tall)).toEqual('top')
  expect(computeDropZone(802, 438, tall)).toEqual('right')
  expect(computeDropZone(620, 438, tall)).toEqual('left')
})

test('the interior of a wide panel favors the stronger visual direction', () => {
  const wide = { left: 0, top: 0, width: 800, height: 200 }
  expect(computeDropZone(560, 145, wide)).toEqual('right')
  expect(computeDropZone(420, 145, wide)).toEqual('bottom')
  expect(computeDropZone(560, 177, wide)).toEqual('bottom')
})

test('computeDropZone returns null outside or on empty rects', () => {
  expect(computeDropZone(50, 340, rect)).toEqual(null)
  expect(computeDropZone(950, 340, rect)).toEqual(null)
  expect(computeDropZone(500, 20, rect)).toEqual(null)
  expect(computeDropZone(500, 700, rect)).toEqual(null)
  expect(computeDropZone(100, 40, { left: 0, top: 0, width: 0, height: 100 })).toEqual(null)
})

test('chooseAddPanelDirection chooses right for wide panes and below for narrow tall panes', () => {
  expect(chooseAddPanelDirection(800, 600, 220, 150)).toEqual('right')
  expect(chooseAddPanelDirection(440, 300, 220, 150)).toEqual('right')
  expect(chooseAddPanelDirection(400, 500, 220, 150)).toEqual('below')
  expect(chooseAddPanelDirection(400, 300, 220, 150)).toEqual('below')
  expect(chooseAddPanelDirection(400, 250, 220, 150)).toEqual('right')
})

test('findGridDropTarget resolves the panel and side from viewport coordinates', () => {
  const targets = [
    { panelId: 'main', rect: { left: 260, top: 0, width: 510, height: 800 } },
    { panelId: 'side-1', rect: { left: 771, top: 0, width: 509, height: 400 } }
  ]

  expect(findGridDropTarget(400, 700, targets)).toEqual({
    targetPanelId: 'main',
    zone: 'bottom'
  })

  expect(findGridDropTarget(650, 400, targets)).toEqual({
    targetPanelId: 'main',
    zone: 'right'
  })

  expect(findGridDropTarget(820, 200, targets)).toEqual({
    targetPanelId: 'side-1',
    zone: 'left'
  })

  expect(findGridDropTarget(100, 200, targets)).toEqual(null)
})

test('findGridDropTarget resolves top and bottom even when a column is excluded', () => {
  const targets = [
    { panelId: 'main', rect: { left: 260, top: 0, width: 340, height: 800 } },
    { panelId: 'side-chat-2', rect: { left: 940, top: 0, width: 340, height: 800 } }
  ]

  expect(findGridDropTarget(1110, 700, targets)).toEqual({
    targetPanelId: 'side-chat-2',
    zone: 'bottom'
  })

  expect(findGridDropTarget(1110, 100, targets)).toEqual({
    targetPanelId: 'side-chat-2',
    zone: 'top'
  })
  expect(findGridDropTarget(700, 400, targets)).toEqual(null)
})
