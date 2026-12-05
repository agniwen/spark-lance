import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadWindowState, resolveWindowState, saveWindowState } from './window-state'
import type { DisplayWorkArea, WindowBoundsDefaults, WindowState } from './window-state'

const DEFAULTS: WindowBoundsDefaults = {
  width: 1120,
  height: 760,
  minWidth: 500,
  minHeight: 520
}

const PRIMARY_DISPLAY: DisplayWorkArea = {
  x: 0,
  y: 0,
  width: 1920,
  height: 1080
}

test('loadWindowState and saveWindowState round-trip and handle invalid files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'spark-lance-window-state-'))
  try {
    const filePath = join(dir, 'nested', 'window-state.json')
    expect(loadWindowState(filePath)).toEqual(null)

    const state: WindowState = {
      width: 1440,
      height: 900,
      x: 120,
      y: 80,
      isMaximized: true
    }
    saveWindowState(filePath, state)
    expect(loadWindowState(filePath)).toEqual(state)

    writeFileSync(filePath, '{not-json', 'utf8')
    expect(loadWindowState(filePath)).toEqual(null)

    writeFileSync(filePath, JSON.stringify({ width: -10, height: 500 }), 'utf8')
    expect(loadWindowState(filePath)).toEqual(null)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('resolveWindowState enforces minimum bounds and restores visible coordinates', () => {
  const resolved = resolveWindowState(
    { width: 320, height: 300, x: 100, y: 60, isMaximized: false },
    [PRIMARY_DISPLAY],
    DEFAULTS
  )
  expect(resolved).toEqual({
    width: 500,
    height: 520,
    x: 100,
    y: 60,
    isMaximized: false
  })
})

test('resolveWindowState drops off-screen coordinates when external display disconnects', () => {
  const resolved = resolveWindowState(
    { width: 2400, height: 1400, x: 2560, y: 100, isMaximized: true },
    [PRIMARY_DISPLAY],
    DEFAULTS
  )
  expect(resolved).toEqual({
    width: 1920,
    height: 1080,
    isMaximized: true
  })
})
