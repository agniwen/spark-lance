import {
  createPopoverController,
  Popover as PopoverRoot,
  PopoverClose as PopoverClosePrimitive,
  PopoverContent as PopoverContentPrimitive,
  PopoverDescription as PopoverDescriptionPrimitive,
  PopoverTitle as PopoverTitlePrimitive,
  PopoverTrigger as PopoverTriggerPrimitive
} from '@ui-sdk/react/popover'
import type React from 'react'
import { ScrollArea } from '@renderer/components/ui/scroll-area'
import { cn } from '@renderer/lib/utils'

export const PopoverCreateHandle: typeof createPopoverController = createPopoverController

export const Popover: typeof PopoverRoot = PopoverRoot

export function PopoverTrigger({
  className,
  children,
  ...props
}: React.ComponentProps<typeof PopoverTriggerPrimitive>): React.ReactElement {
  return (
    <PopoverTriggerPrimitive className={className} {...props}>
      {children}
    </PopoverTriggerPrimitive>
  )
}

export function PopoverPopup({
  children,
  className,
  side = 'bottom',
  align = 'center',
  sideOffset = 4,
  alignOffset = 0,
  tooltipStyle = false,
  ...props
}: React.ComponentProps<typeof PopoverContentPrimitive> & {
  tooltipStyle?: boolean
  children?: React.ReactNode
}): React.ReactElement | null {
  return (
    <PopoverContentPrimitive
      align={align}
      alignOffset={alignOffset}
      className={cn(
        'relative z-50 flex max-h-(--available-height) max-w-(--available-width) origin-(--transform-origin) rounded-lg border bg-popover not-dark:bg-clip-padding px-4 py-4 text-popover-foreground shadow-lg/5 outline-none transition-[width,height,scale,opacity] before:pointer-events-none before:absolute before:inset-0 before:rounded-[calc(var(--radius-lg)-1px)] before:shadow-[0_1px_--theme(--color-black/4%)] has-data-[slot=calendar]:rounded-xl has-data-[slot=calendar]:p-2 has-data-[slot=calendar]:before:rounded-[calc(var(--radius-xl)-1px)] data-starting-style:scale-98 data-starting-style:opacity-0 dark:before:shadow-[0_-1px_--theme(--color-white/6%)]',
        tooltipStyle &&
          'w-fit text-balance rounded-md px-2 py-1 text-xs shadow-md/5 before:rounded-[calc(var(--radius-md)-1px)]',
        className
      )}
      side={side}
      sideOffset={sideOffset}
      {...props}
    >
      {tooltipStyle ? (
        children
      ) : (
        <ScrollArea
          className="h-auto! max-h-(--available-height) **:data-[slot=scroll-area-viewport]:h-auto! **:data-[slot=scroll-area-viewport]:max-h-(--available-height)"
          scrollFade
        >
          {children}
        </ScrollArea>
      )}
    </PopoverContentPrimitive>
  )
}

export function PopoverClose(
  props: React.ComponentProps<typeof PopoverClosePrimitive>
): React.ReactElement | null {
  return <PopoverClosePrimitive {...props} />
}

export function PopoverTitle({
  className,
  ...props
}: React.ComponentProps<typeof PopoverTitlePrimitive>): React.ReactElement | null {
  return (
    <PopoverTitlePrimitive
      className={cn('font-semibold text-lg leading-none', className)}
      {...props}
    />
  )
}

export function PopoverDescription({
  className,
  ...props
}: React.ComponentProps<typeof PopoverDescriptionPrimitive>): React.ReactElement | null {
  return (
    <PopoverDescriptionPrimitive
      className={cn('text-muted-foreground text-sm', className)}
      {...props}
    />
  )
}

export { PopoverPopup as PopoverContent }
