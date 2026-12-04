export const splitDividerSize = 1

export interface SplitBoundsOptions {
  readonly containerSize: number
  readonly preferredMin: number
  readonly absoluteMin: number
  readonly max: number
  readonly minSibling: number
}

export interface SplitBounds {
  readonly min: number
  readonly max: number
}

export interface ProportionalTrackBounds {
  readonly available: number
  readonly min: number
  readonly max: number
  readonly size: number
  readonly defaultSize: number
}

export function clampPaneSize(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function computeSplitBounds(options: SplitBoundsOptions): SplitBounds {
  const min = Math.min(
    options.preferredMin,
    Math.max(options.absoluteMin, Math.floor(options.containerSize / 3))
  )
  const max = Math.min(options.max, Math.max(min, options.containerSize - options.minSibling))
  return { min, max }
}

export function roundSplitRatio(ratio: number): number {
  return Math.round(ratio * 10_000) / 10_000
}

export function mirrorSplitRatio(ratio: number): number {
  return roundSplitRatio(1 - ratio)
}

export function computeProportionalTrackBounds(
  containerSize: number,
  ratio: number,
  minPaneSize: number,
  dividerSize: number = splitDividerSize
): ProportionalTrackBounds {
  const available = Math.max(1, containerSize - dividerSize)
  const effectiveMin = Math.min(minPaneSize, available / 2)
  const min = Math.round(effectiveMin)
  const max = Math.max(min, Math.round(available - effectiveMin))
  const size = clampPaneSize(Math.round(available * ratio), min, max)
  const defaultSize = clampPaneSize(Math.round(available * 0.5), min, max)
  return { available, min, max, size, defaultSize }
}

export function ratioFromTrackSize(
  trackSize: number,
  available: number,
  minRatio = 0.1,
  maxRatio = 0.9
): number {
  if (available <= 0) {
    return 0.5
  }
  return roundSplitRatio(clampPaneSize(trackSize / available, minRatio, maxRatio))
}
