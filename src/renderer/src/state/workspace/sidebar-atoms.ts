import { atom } from 'jotai'
import { createBooleanAtom, createBoundedIntAtom } from './persisted-atoms'

export const sidebarWidthLimits = {
  default: 260,
  min: 136,
  max: 400
} as const

// Keep the previous storage key so existing installations keep their sidebar width.
export const sidebarWidthAtom = createBoundedIntAtom(
  'spark-lance:sidebar-width',
  sidebarWidthLimits
)

export const sidebarOpenAtom = createBooleanAtom('spark-lance:sidebar-open', true)
export const sidebarScratchOpenAtom = createBooleanAtom('spark-lance:sidebar-scratch-open', true)
export const sidebarProjectsOpenAtom = createBooleanAtom('spark-lance:sidebar-projects-open', true)

export const toggleSidebarAtom = atom(null, (get, set): void => {
  set(sidebarOpenAtom, !get(sidebarOpenAtom))
})
