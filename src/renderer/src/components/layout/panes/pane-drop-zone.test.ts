import { expect, test } from 'bun:test'
import { chooseAddPanelDirection, computeDropZone, findGridDropTarget } from './pane-drop-zone'

const rect = { left: 100, top: 40, width: 800, height: 600 }

test('computeDropZone returns top and bottom for upper and lower quarters', () => {
  expect(computeDropZone(500, 100, rect)).toEqual('top')
  expect(computeDropZone(500, 560, rect)).toEqual('bottom')
})

test('computeDropZone returns left and right in the middle band', () => {
  expect(computeDropZone(250, 340, rect)).toEqual('left')
  expect(computeDropZone(750, 340, rect)).toEqual('right')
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

test('findGridDropTarget hits the right target panel and computes stage-relative overlay', () => {
  const stageRect = { left: 260, top: 0, width: 1020, height: 800 }
  const targets = [
    { panelId: 'main', rect: { left: 260, top: 0, width: 510, height: 800 } },
    { panelId: 'side-1', rect: { left: 771, top: 0, width: 509, height: 400 } }
  ]

  expect(findGridDropTarget(400, 700, targets, stageRect)).toEqual({
    targetPanelId: 'main',
    zone: 'bottom',
    overlay: { left: 3, top: 403, width: 504, height: 394 }
  })

  expect(findGridDropTarget(650, 400, targets, stageRect)).toEqual({
    targetPanelId: 'main',
    zone: 'right',
    overlay: { left: 258, top: 3, width: 249, height: 794 }
  })

  expect(findGridDropTarget(820, 200, targets, stageRect)).toEqual({
    targetPanelId: 'side-1',
    zone: 'left',
    overlay: { left: 514, top: 3, width: 249, height: 394 }
  })

  expect(findGridDropTarget(100, 200, targets, stageRect)).toEqual(null)
})

test('findGridDropTarget resolves bottom zone of third horizontal panel accurately', () => {
  const stageRect = { left: 260, top: 0, width: 1020, height: 800 }
  const targets = [
    { panelId: 'main', rect: { left: 260, top: 0, width: 340, height: 800 } },
    { panelId: 'side-chat-2', rect: { left: 940, top: 0, width: 340, height: 800 } }
  ]

  expect(findGridDropTarget(1110, 700, targets, stageRect)).toEqual({
    targetPanelId: 'side-chat-2',
    zone: 'bottom',
    overlay: { left: 683, top: 403, width: 334, height: 394 }
  })

  expect(findGridDropTarget(1110, 100, targets, stageRect)).toEqual({
    targetPanelId: 'side-chat-2',
    zone: 'top',
    overlay: { left: 683, top: 3, width: 334, height: 394 }
  })
})
