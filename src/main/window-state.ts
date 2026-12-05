import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export interface WindowBounds {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface WindowState {
  width: number
  height: number
  x?: number
  y?: number
  isMaximized?: boolean
}

export type DisplayWorkArea = WindowBounds

export interface WindowBoundsDefaults {
  readonly width: number
  readonly height: number
  readonly minWidth: number
  readonly minHeight: number
}

const MIN_VISIBLE_X_PX = 80
const MIN_VISIBLE_Y_PX = 40

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isVisibleOnWorkArea(bounds: WindowBounds, workArea: DisplayWorkArea): boolean {
  const overlapX =
    Math.min(bounds.x + bounds.width, workArea.x + workArea.width) - Math.max(bounds.x, workArea.x)
  const overlapY =
    Math.min(bounds.y + bounds.height, workArea.y + workArea.height) -
    Math.max(bounds.y, workArea.y)
  return overlapX >= MIN_VISIBLE_X_PX && overlapY >= MIN_VISIBLE_Y_PX
}

export function loadWindowState(filePath: string): WindowState | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(filePath, 'utf8'))
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return null
    }
    const width = 'width' in parsed ? parsed.width : undefined
    const height = 'height' in parsed ? parsed.height : undefined
    if (!isFiniteNumber(width) || !isFiniteNumber(height) || width <= 0 || height <= 0) {
      return null
    }
    const state: WindowState = {
      width: Math.round(width),
      height: Math.round(height)
    }
    const x = 'x' in parsed ? parsed.x : undefined
    const y = 'y' in parsed ? parsed.y : undefined
    if (isFiniteNumber(x) && isFiniteNumber(y)) {
      state.x = Math.round(x)
      state.y = Math.round(y)
    }
    const isMaximized = 'isMaximized' in parsed ? parsed.isMaximized : undefined
    if (typeof isMaximized === 'boolean') {
      state.isMaximized = isMaximized
    }
    return state
  } catch {
    return null
  }
}

export function saveWindowState(filePath: string, state: WindowState): void {
  try {
    mkdirSync(dirname(filePath), { recursive: true })
    writeFileSync(filePath, `${JSON.stringify(state, null, 2)}\n`, 'utf8')
  } catch {
    // Non-fatal: failing to persist window bounds should never block closing or resizing.
    // 非致命错误：保存窗口尺寸失败不应阻塞窗口缩放或退出。
  }
}

export function resolveWindowState(
  saved: WindowState | null,
  workAreas: ReadonlyArray<DisplayWorkArea>,
  defaults: WindowBoundsDefaults
): WindowState {
  const primary = workAreas[0]
  const rawWidth = saved ? saved.width : defaults.width
  const rawHeight = saved ? saved.height : defaults.height
  const clampedWidth = Math.max(defaults.minWidth, rawWidth)
  const clampedHeight = Math.max(defaults.minHeight, rawHeight)

  const width = primary
    ? Math.max(defaults.minWidth, Math.min(clampedWidth, primary.width))
    : clampedWidth
  const height = primary
    ? Math.max(defaults.minHeight, Math.min(clampedHeight, primary.height))
    : clampedHeight

  const isMaximized = saved?.isMaximized

  if (!saved || saved.x === undefined || saved.y === undefined) {
    const result: WindowState = { width, height }
    if (isMaximized !== undefined) {
      result.isMaximized = isMaximized
    }
    return result
  }

  // Ensure the restored window intersects an active display so it is never trapped off-screen.
  // 确保恢复的窗口与当前可用显示器有足够交集，防止外接显示器断开后窗口跑到屏幕外。
  const candidate: WindowBounds = {
    x: saved.x,
    y: saved.y,
    width: clampedWidth,
    height: clampedHeight
  }
  const visible = workAreas.some((area) => isVisibleOnWorkArea(candidate, area))
  if (!visible) {
    const fallback: WindowState = { width, height }
    if (isMaximized !== undefined) {
      fallback.isMaximized = isMaximized
    }
    return fallback
  }

  const resolved: WindowState = {
    width: clampedWidth,
    height: clampedHeight,
    x: saved.x,
    y: saved.y
  }
  if (isMaximized !== undefined) {
    resolved.isMaximized = isMaximized
  }
  return resolved
}
