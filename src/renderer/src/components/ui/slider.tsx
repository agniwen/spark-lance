import {
  Slider as SliderRoot,
  SliderControl,
  SliderIndicator,
  SliderThumb,
  SliderTrack,
  SliderValue as SliderValuePrimitive
} from '@ui-sdk/react/slider'
import React from 'react'
import { cn } from '@renderer/lib/utils'

export function Slider<Value extends number | Array<number> = number | Array<number>>({
  className,
  children,
  defaultValue,
  value,
  min = 0,
  max = 100,
  ...props
}: React.ComponentProps<typeof SliderRoot<Value>> & {
  children?: React.ReactNode
}): React.ReactElement {
  const _values = React.useMemo((): Array<number> => {
    const source = value ?? defaultValue ?? min
    if (typeof source === 'number') {
      return [source]
    }
    return source.flatMap((item) => (typeof item === 'number' ? [item] : []))
  }, [value, defaultValue, min])

  return (
    <SliderRoot
      className={cn('data-[orientation=horizontal]:w-full', className)}
      defaultValue={defaultValue}
      max={max}
      min={min}
      thumbAlignment="edge"
      value={value}
      {...props}
    >
      {children}
      <SliderControl className="flex touch-none select-none data-disabled:pointer-events-none data-[orientation=vertical]:h-full data-[orientation=vertical]:min-h-44 data-[orientation=horizontal]:w-full data-[orientation=horizontal]:min-w-44 data-[orientation=vertical]:flex-col data-disabled:opacity-64">
        <SliderTrack className="relative grow select-none before:absolute before:rounded-full before:bg-input data-[orientation=horizontal]:h-1 data-[orientation=vertical]:h-full data-[orientation=horizontal]:w-full data-[orientation=vertical]:w-1 data-[orientation=horizontal]:before:inset-x-0.5 data-[orientation=vertical]:before:inset-x-0 data-[orientation=horizontal]:before:inset-y-0 data-[orientation=vertical]:before:inset-y-0.5">
          <SliderIndicator className="select-none rounded-full bg-primary data-[orientation=horizontal]:ms-0.5 data-[orientation=vertical]:mb-0.5" />
          {Array.from({ length: _values.length }, (_, index) => (
            <SliderThumb
              className="block shrink-0 select-none rounded-full border border-input bg-white not-dark:bg-clip-padding shadow-xs/5 outline-none transition-[box-shadow,scale] before:absolute before:inset-0 before:rounded-full before:shadow-[0_1px_--theme(--color-black/4%)] has-focus-visible:ring-[3px] has-focus-visible:ring-ring/24 data-dragging:scale-120 size-4 dark:border-background dark:has-focus-visible:ring-ring/48 [:has(*:focus-visible),[data-dragging]]:shadow-none"
              index={index}
              key={String(index)}
            />
          ))}
        </SliderTrack>
      </SliderControl>
    </SliderRoot>
  )
}

export function SliderValue({
  className,
  ...props
}: React.ComponentProps<typeof SliderValuePrimitive>): React.ReactElement {
  return <SliderValuePrimitive className={cn('flex justify-end text-sm', className)} {...props} />
}
