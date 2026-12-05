import { expect, test } from 'bun:test'
import {
  addTilingPanel,
  createTilingPanel,
  measureTilingLayout,
  moveTilingPanel,
  removeTilingPanel,
  resizeTilingLayout
} from './layout'
import type { TilingNode, TilingViewport } from './layout'

const viewport: TilingViewport = { width: 1200, height: 800, minWidth: 220, minHeight: 150, gap: 4 }

function expectClose(actual: number, expected: number): void {
  expect(Math.round((actual - expected) * 1e6)).toEqual(0)
}

function row(ids: ReadonlyArray<string>, bounds = viewport): TilingNode {
  let tree: TilingNode = createTilingPanel(ids[0])
  for (const [index, id] of ids.slice(1).entries()) {
    tree = addTilingPanel(tree, id, ids[index], 'right', bounds)
  }
  return tree
}

function expectRectSize(
  tree: TilingNode,
  id: string,
  width: number,
  height: number,
  bounds = viewport
): void {
  const rect = measureTilingLayout(tree, bounds).panels.get(id)!
  expectClose(rect.width, width)
  expectClose(rect.height, height)
}

test('moving the middle panel below the right one preserves the right column width', () => {
  const tree = row(['1', '2', '3'])
  const before = measureTilingLayout(tree, viewport).panels
  const moved = moveTilingPanel(tree, '2', '3', 'bottom', viewport)
  const width = before.get('3')!.width
  const left = before.get('1')!.width + before.get('2')!.width + viewport.gap
  expectRectSize(moved, '1', left, 800)
  expectRectSize(moved, '3', width, 398)
  expectRectSize(moved, '2', width, 398)
  expectClose(measureTilingLayout(moved, viewport).panels.get('2')!.top, 402)
})

test('moving left of the source skips the target track and grows the right neighbor', () => {
  const bounds = { ...viewport, width: 2000 }
  const tree = row(['1', '2', '3', '4'], bounds)
  const before = measureTilingLayout(tree, bounds).panels
  const moved = moveTilingPanel(tree, '2', '1', 'top', bounds)
  expectRectSize(moved, '1', before.get('1')!.width, 398, bounds)
  expectRectSize(moved, '2', before.get('1')!.width, 398, bounds)
  expectRectSize(moved, '3', before.get('2')!.width + before.get('3')!.width + 4, 800, bounds)
  expect(measureTilingLayout(moved, bounds).panels.get('4')).toEqual(before.get('4'))
})

test('a fourth column keeps its exact bounds when the second is moved below the third', () => {
  const bounds = { ...viewport, width: 2000 }
  const tree = row(['1', '2', '3', '4'], bounds)
  const before = measureTilingLayout(tree, bounds).panels
  const moved = moveTilingPanel(tree, '2', '3', 'bottom', bounds)
  expectRectSize(moved, '1', before.get('1')!.width + before.get('2')!.width + 4, 800, bounds)
  expectRectSize(moved, '3', before.get('3')!.width, 398, bounds)
  expect(measureTilingLayout(moved, bounds).panels.get('4')).toEqual(before.get('4'))
})

test('moving out of a nested column collapses it while preserving unaffected dimensions', () => {
  const tree = addTilingPanel(row(['1', '2']), '3', '1', 'bottom', viewport)
  const before = measureTilingLayout(tree, viewport).panels
  const moved = moveTilingPanel(tree, '3', '2', 'top', viewport)
  expectRectSize(moved, '1', before.get('1')!.width, 800)
  expectRectSize(moved, '2', before.get('2')!.width, 398)
  expectRectSize(moved, '3', before.get('2')!.width, 398)
  expect(measureTilingLayout(moved, viewport).sashes.length).toEqual(2)
})

test('same-axis reorder carries panel sizes and a same-position drop is a no-op', () => {
  const tree = row(['1', '2', '3'])
  const before = measureTilingLayout(tree, viewport).panels
  const moved = moveTilingPanel(tree, '2', '1', 'left', viewport)
  expect([...measureTilingLayout(moved, viewport).panels.keys()]).toEqual(['2', '1', '3'])
  for (const [id, rect] of before) {
    expectRectSize(moved, id, rect.width, rect.height)
  }
  expect(moveTilingPanel(tree, '2', '1', 'right', viewport) === tree).toEqual(true)
})

test('invalid drop and last panel removal keep the original tree', () => {
  const bounds = { ...viewport, height: 290 }
  const first = createTilingPanel('1')
  const tree = row(['1', '2', '3'], bounds)
  expect(moveTilingPanel(tree, '2', '3', 'bottom', bounds) === tree).toEqual(true)
  expect(moveTilingPanel(tree, '2', 'missing', 'bottom', bounds) === tree).toEqual(true)
  expect(removeTilingPanel(first, '1', bounds) === first).toEqual(true)
})

test('sash resizing clamps only its two tracks and closing fills the gap locally', () => {
  const tree = row(['1', '2', '3'])
  const before = measureTilingLayout(tree, viewport)
  const sash = before.sashes.find(({ index, path }) => index === 0 && path.length === 0)!
  const resized = resizeTilingLayout(before, sash, 2000)
  expectRectSize(resized, '2', 220, 800)
  expectRectSize(resized, '3', before.panels.get('3')!.width, 800)
  const closed = removeTilingPanel(resized, '2', viewport)
  expectRectSize(closed, '3', before.panels.get('3')!.width, 800)
  expect(measureTilingLayout(closed, viewport).sashes.length).toEqual(1)
})

test('repeated resize previews are anchored to one measured layout', () => {
  const tree = addTilingPanel(row(['1', '2', '3']), '4', '3', 'bottom', viewport)
  const base = measureTilingLayout(tree, viewport)
  const sash = base.sashes.find(({ index, path }) => index === 0 && path.length === 0)!
  const preview = measureTilingLayout(resizeTilingLayout(base, sash, sash.size + 40), viewport)
  const next = measureTilingLayout(resizeTilingLayout(base, sash, sash.size - 40), viewport)

  expectClose(preview.panels.get('1')!.width, sash.size + 40)
  expectClose(next.panels.get('1')!.width, sash.size - 40)
  expect(next.panels.get('3')).toEqual(base.panels.get('3'))
  expect(next.panels.get('4')).toEqual(base.panels.get('4'))
  expect(resizeTilingLayout(base, sash, sash.size) === tree).toEqual(true)
})

test('window shrink keeps every pane inside the viewport and recovers the sizes on growth', () => {
  const tree = addTilingPanel(row(['1', '2', '3']), '4', '3', 'top', viewport)
  const tiny = { ...viewport, width: 5, height: 3 }
  const compact = measureTilingLayout(tree, tiny)
  for (const rect of compact.panels.values()) {
    expect(rect.width >= 0).toEqual(true)
    expect(rect.height >= 0).toEqual(true)
    expect(rect.left + rect.width <= tiny.width + 1e-6).toEqual(true)
    expect(rect.top + rect.height <= tiny.height + 1e-6).toEqual(true)
  }
  expectRectSize(tree, '1', 598, 800)
  expectRectSize(tree, '4', 297, 398)
})
