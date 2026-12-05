import {
  createTooltipController,
  Tooltip as TooltipRoot,
  TooltipContent as TooltipContentPrimitive,
  TooltipTrigger as TooltipTriggerPrimitive
} from '@ui-sdk/react/tooltip'
import React from 'react'
import { cn } from '@renderer/lib/utils'

const TooltipDelayContext = React.createContext<number | undefined>(undefined)

export function TooltipProvider({
  delay,
  children
}: {
  delay?: number
  children: React.ReactNode
}): React.ReactElement {
  return <TooltipDelayContext.Provider value={delay}>{children}</TooltipDelayContext.Provider>
}

export function Tooltip({
  delay: delayProp,
  ...props
}: React.ComponentProps<typeof TooltipRoot>): React.ReactElement {
  const contextDelay = React.useContext(TooltipDelayContext)
  return <TooltipRoot delay={delayProp ?? contextDelay} {...props} />
}

export function TooltipTrigger(
  props: React.ComponentProps<typeof TooltipTriggerPrimitive>
): React.ReactElement {
  return <TooltipTriggerPrimitive {...props} />
}

export function TooltipPopup({
  className,
  align = 'center',
  sideOffset = 4,
  side = 'top',
  children,
  ...props
}: React.ComponentProps<typeof TooltipContentPrimitive>): React.ReactElement {
  return (
    <TooltipContentPrimitive
      align={align}
      className={cn(
        'z-50 max-w-(--available-width) origin-(--transform-origin) text-balance rounded-md border bg-popover not-dark:bg-clip-padding px-2 py-1 text-popover-foreground text-xs shadow-md/5 transition-[opacity,scale] before:pointer-events-none before:absolute before:inset-0 before:rounded-[calc(var(--radius-md)-1px)] before:shadow-[0_1px_--theme(--color-black/4%)] data-ending-style:scale-98 data-starting-style:scale-98 data-ending-style:opacity-0 data-starting-style:opacity-0 data-instant:duration-0 dark:before:shadow-[0_-1px_--theme(--color-white/6%)]',
        className
      )}
      side={side}
      sideOffset={sideOffset}
      {...props}
    >
      {children}
    </TooltipContentPrimitive>
  )
}

export { createTooltipController as TooltipCreateHandle, TooltipPopup as TooltipContent }
