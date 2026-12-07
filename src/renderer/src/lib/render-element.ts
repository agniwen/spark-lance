import type {
  ComponentPropsWithRef,
  ComponentRef,
  CSSProperties,
  ElementType,
  ReactElement,
  Ref
} from 'react'
import { cloneElement, createElement, isValidElement } from 'react'
import { cn } from '@renderer/lib/utils'

export type RenderProp<Props = ComponentPropsWithRef<'div'>> =
  | ReactElement
  | ((props: Props) => ReactElement)

type DataAttributes = { [key: `data-${string}`]: string | number | boolean | undefined }

export type RenderElementProps<T extends ElementType> = Omit<ComponentPropsWithRef<T>, 'render'> &
  DataAttributes & {
    render?: RenderProp<Omit<RenderElementProps<T>, 'render'>>
  }

type ElementRef<T = HTMLElement> = Ref<T>

function assignRef<T>(ref: ElementRef<T> | undefined | null, value: T | null): void {
  if (!ref) {
    return
  }
  if (typeof ref === 'function') {
    ref(value)
    return
  }
  ref.current = value
}

export function composeRefs<T>(
  ...refs: Array<ElementRef<T> | undefined | null>
): ElementRef<T> | undefined {
  const valid = refs.filter((ref): ref is ElementRef<T> => Boolean(ref))
  if (valid.length === 0) {
    return undefined
  }
  if (valid.length === 1) {
    return valid[0]
  }
  return (value: T | null) => {
    for (const ref of valid) {
      assignRef(ref, value)
    }
  }
}

function isEventHandler(key: string, value: unknown): value is (...args: Array<never>) => void {
  return key.startsWith('on') && typeof value === 'function'
}

function isRefValue<T>(value: unknown): value is ElementRef<T> {
  return (
    typeof value === 'function' ||
    (typeof value === 'object' && value !== null && 'current' in value)
  )
}

function isStyleObject(value: unknown): value is CSSProperties {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function mergeElementProps<T extends object, U extends object>(
  baseProps: T,
  overrideProps: U
) {
  const entries = new Map<string, unknown>(Object.entries(baseProps))

  for (const [key, value] of Object.entries(overrideProps)) {
    if (value === undefined) {
      continue
    }
    const baseValue = entries.get(key)
    if (key === 'className') {
      entries.set(
        key,
        cn(
          typeof baseValue === 'string' ? baseValue : undefined,
          typeof value === 'string' ? value : undefined
        )
      )
    } else if (key === 'style' && isStyleObject(baseValue) && isStyleObject(value)) {
      entries.set(key, { ...baseValue, ...value })
    } else if (key === 'ref') {
      entries.set(
        key,
        composeRefs(
          isRefValue(baseValue) ? baseValue : undefined,
          isRefValue(value) ? value : undefined
        )
      )
    } else if (isEventHandler(key, baseValue) && isEventHandler(key, value)) {
      entries.set(key, (...args: Array<never>) => {
        value(...args)
        baseValue(...args)
      })
    } else {
      entries.set(key, value)
    }
  }

  return Object.fromEntries(entries)
}

export function renderElement<T extends ElementType>(
  Tag: T,
  { render, ...props }: RenderElementProps<T>,
  refs: Array<ElementRef<ComponentRef<T>> | undefined | null> = []
): ReactElement {
  const refProp = 'ref' in props && isRefValue<ComponentRef<T>>(props.ref) ? props.ref : undefined
  const composedRef = composeRefs(...refs, refProp)
  const resolvedProps = composedRef ? { ...props, ref: composedRef } : props

  if (typeof render === 'function') {
    return render(resolvedProps)
  }

  if (isValidElement(render)) {
    const elementProps =
      typeof render.props === 'object' && render.props !== null ? render.props : {}
    return cloneElement(render, mergeElementProps(resolvedProps, elementProps))
  }

  return createElement(Tag, resolvedProps)
}
