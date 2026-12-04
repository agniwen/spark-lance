import { expect, test } from 'bun:test'
import {
  clampPaneSize,
  computeProportionalTrackBounds,
  computeSplitBounds,
  mirrorSplitRatio,
  ratioFromTrackSize,
  roundSplitRatio
} from './pane-bounds'

test('clampPaneSize clamps values within min and max', () => {
  expect(clampPaneSize(120, 200, 400)).toEqual(200)
  expect(clampPaneSize(520, 200, 400)).toEqual(400)
  expect(clampPaneSize(300, 200, 400)).toEqual(300)
})

test('computeSplitBounds uses preferredMin and max on roomy desktop containers', () => {
  expect(
    computeSplitBounds({
      containerSize: 1200,
      preferredMin: 210,
      absoluteMin: 136,
      max: 400,
      minSibling: 260
    })
  ).toEqual({ min: 210, max: 400 })
})

test('computeSplitBounds shrinks min down to absoluteMin and caps max to preserve sibling width', () => {
  expect(
    computeSplitBounds({
      containerSize: 480,
      preferredMin: 210,
      absoluteMin: 136,
      max: 400,
      minSibling: 260
    })
  ).toEqual({ min: 160, max: 220 })
})

test('computeSplitBounds keeps max at least equal to min on degenerate containers', () => {
  expect(
    computeSplitBounds({
      containerSize: 300,
      preferredMin: 210,
      absoluteMin: 136,
      max: 400,
      minSibling: 260
    })
  ).toEqual({ min: 136, max: 136 })
})

test('roundSplitRatio and mirrorSplitRatio preserve 4-decimal precision', () => {
  expect(roundSplitRatio(0.33336)).toEqual(0.3334)
  expect(mirrorSplitRatio(0.7)).toEqual(0.3)
  expect(mirrorSplitRatio(0.3334)).toEqual(0.6666)
})

test('computeProportionalTrackBounds computes full range and clamps on narrow containers', () => {
  expect(computeProportionalTrackBounds(1001, 0.5, 280)).toEqual({
    available: 1000,
    min: 280,
    max: 720,
    size: 500,
    defaultSize: 500
  })

  expect(computeProportionalTrackBounds(1001, 0.85, 280)).toEqual({
    available: 1000,
    min: 280,
    max: 720,
    size: 720,
    defaultSize: 500
  })

  expect(computeProportionalTrackBounds(461, 0.7, 280)).toEqual({
    available: 460,
    min: 230,
    max: 230,
    size: 230,
    defaultSize: 230
  })
})

test('ratioFromTrackSize computes clamped rounded ratio', () => {
  expect(ratioFromTrackSize(700, 1000)).toEqual(0.7)
  expect(ratioFromTrackSize(50, 1000)).toEqual(0.1)
  expect(ratioFromTrackSize(980, 1000)).toEqual(0.9)
  expect(ratioFromTrackSize(100, 0)).toEqual(0.5)
})
