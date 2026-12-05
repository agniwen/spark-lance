import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown'
import {
  Accordion as AccordionRoot,
  AccordionHeader,
  AccordionItem as AccordionItemPrimitive,
  AccordionPanel as AccordionPanelPrimitive,
  AccordionTrigger as AccordionTriggerPrimitive
} from '@ui-sdk/react/accordion'
import type React from 'react'
import { cn } from '@renderer/lib/utils'

export function Accordion<T extends string = string>(
  props: React.ComponentProps<typeof AccordionRoot<T>>
): React.ReactElement | null {
  return <AccordionRoot {...props} />
}

export function AccordionItem({
  className,
  ...props
}: React.ComponentProps<typeof AccordionItemPrimitive>): React.ReactElement | null {
  return (
    <AccordionItemPrimitive className={cn('border-b last:border-b-0', className)} {...props} />
  )
}

export function AccordionTrigger({
  className,
  children,
  ...props
}: React.ComponentProps<typeof AccordionTriggerPrimitive> & {
  children?: React.ReactNode
}): React.ReactElement | null {
  return (
    <AccordionHeader className="flex">
      <AccordionTriggerPrimitive
        className={cn(
          'flex flex-1 cursor-default items-start justify-between gap-4 rounded-md py-4 text-left font-medium text-sm outline-none transition-all focus-visible:ring-[3px] focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-64 data-open:*:data-[slot=accordion-indicator]:rotate-180',
          className
        )}
        {...props}
      >
        {children}
        <CaretDownIcon
          className="pointer-events-none size-4 shrink-0 translate-y-0.5 opacity-80 transition-transform duration-200 ease-in-out"
          data-slot="accordion-indicator"
        />
      </AccordionTriggerPrimitive>
    </AccordionHeader>
  )
}

export function AccordionPanel({
  className,
  children,
  ...props
}: React.ComponentProps<typeof AccordionPanelPrimitive> & {
  children?: React.ReactNode
}): React.ReactElement | null {
  return (
    <AccordionPanelPrimitive
      className="overflow-hidden text-muted-foreground text-sm transition-[height] duration-200 ease-in-out data-ending-style:h-0 data-starting-style:h-0"
      {...props}
    >
      <div className={cn('pt-0 pb-4', className)}>{children}</div>
    </AccordionPanelPrimitive>
  )
}

export { AccordionPanel as AccordionContent }
