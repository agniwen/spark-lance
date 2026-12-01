import { atom } from 'jotai'
import { atomWithStorage } from 'jotai/utils'

export const sidebarWidthLimits = {
  default: 260,
  min: 136,
  max: 400
} as const

// Keep the previous storage key so existing installations keep their sidebar width.
const storedWidth = atomWithStorage<unknown>(
  'spark-lance:sidebar-width',
  sidebarWidthLimits.default,
  undefined,
  { getOnInit: true }
)

const storedOpen = atomWithStorage<unknown>('spark-lance:sidebar-open', true, undefined, {
  getOnInit: true
})

export const sidebarWidthAtom = atom(
  (get): number => {
    const width = get(storedWidth)
    return typeof width === 'number' &&
      Number.isInteger(width) &&
      width >= sidebarWidthLimits.min &&
      width <= sidebarWidthLimits.max
      ? width
      : sidebarWidthLimits.default
  },
  (_get, set, width: number): void => set(storedWidth, width)
)

export const sidebarOpenAtom = atom(
  (get): boolean => get(storedOpen) !== false,
  (_get, set, open: boolean): void => set(storedOpen, open)
)

export const toggleSidebarAtom = atom(null, (get, set): void => {
  set(sidebarOpenAtom, !get(sidebarOpenAtom))
})
