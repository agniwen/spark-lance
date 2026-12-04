import { atom } from 'jotai'
import type { WritableAtom } from 'jotai'
import { atomWithStorage } from 'jotai/utils'

export interface IntegerRange {
  readonly default: number
  readonly min: number
  readonly max: number
}

export function createBoundedIntAtom(
  key: string,
  limits: IntegerRange
): WritableAtom<number, [number], void> {
  const stored = atomWithStorage<unknown>(key, limits.default, undefined, { getOnInit: true })

  return atom(
    (get): number => {
      const value = get(stored)
      return typeof value === 'number' &&
        Number.isInteger(value) &&
        value >= limits.min &&
        value <= limits.max
        ? value
        : limits.default
    },
    (_get, set, next: number): void => set(stored, next)
  )
}

export function createBooleanAtom(
  key: string,
  defaultValue: boolean
): WritableAtom<boolean, [boolean], void> {
  const stored = atomWithStorage<unknown>(key, defaultValue, undefined, { getOnInit: true })

  return atom(
    (get): boolean => {
      const value = get(stored)
      return typeof value === 'boolean' ? value : defaultValue
    },
    (_get, set, next: boolean): void => set(stored, next)
  )
}
