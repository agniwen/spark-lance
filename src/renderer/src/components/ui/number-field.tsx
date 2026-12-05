import { MinusIcon } from '@phosphor-icons/react/dist/csr/Minus'
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus'
import {
  NumberInput,
  NumberInputControl,
  NumberInputDecrement,
  NumberInputGroup,
  NumberInputIncrement,
  NumberInputScrubArea,
  NumberInputScrubAreaCursor
} from '@ui-sdk/react/number-input'
import React from 'react'
import { Label } from '@renderer/components/ui/label'
import { cn } from '@renderer/lib/utils'

export const NumberFieldContext: React.Context<{
  fieldId: string
} | null> = React.createContext<{
  fieldId: string
} | null>(null)

export function NumberField({
  id,
  className,
  size = 'default',
  ...props
}: React.ComponentProps<typeof NumberInput> & {
  size?: 'sm' | 'default' | 'lg'
}): React.ReactElement {
  const generatedId = React.useId()
  const fieldId = id ?? generatedId

  return (
    <NumberFieldContext.Provider value={{ fieldId }}>
      <NumberInput
        className={cn('flex w-full flex-col items-start gap-2', className)}
        data-size={size}
        id={fieldId}
        {...props}
      />
    </NumberFieldContext.Provider>
  )
}

export function NumberFieldGroup({
  className,
  ...props
}: React.ComponentProps<typeof NumberInputGroup>): React.ReactElement | null {
  return (
    <NumberInputGroup
      className={cn(
        "relative flex w-full justify-between rounded-lg border border-input bg-background not-dark:bg-clip-padding text-foreground shadow-xs/5 transition-shadow before:pointer-events-none before:absolute before:inset-px before:rounded-[calc(var(--radius-lg)-1px)] not-data-disabled:not-aria-invalid:before:shadow-[0_1px_--theme(--color-black/4%)] has-aria-invalid:border-destructive/36 focus-within:has-aria-invalid:border-destructive/64 data-disabled:pointer-events-none data-disabled:opacity-64 text-sm dark:bg-input/32 dark:not-data-disabled:not-aria-invalid:before:shadow-[0_-1px_--theme(--color-white/6%)] [&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0 [[data-disabled],[aria-invalid]]:shadow-none",
        className
      )}
      {...props}
    />
  )
}

export function NumberFieldDecrement({
  className,
  ...props
}: React.ComponentProps<typeof NumberInputDecrement>): React.ReactElement | null {
  return (
    <NumberInputDecrement
      className={cn(
        'relative flex shrink-0 cursor-default items-center justify-center rounded-s-[calc(var(--radius-lg)-1px)] in-data-[size=sm]:px-[calc(--spacing(2.5)-1px)] px-[calc(--spacing(3)-1px)] transition-colors pointer-coarse:after:absolute pointer-coarse:after:size-full pointer-coarse:after:min-h-11 pointer-coarse:after:min-w-11 hover:bg-accent',
        className
      )}
      {...props}
    >
      <MinusIcon />
    </NumberInputDecrement>
  )
}

export function NumberFieldIncrement({
  className,
  ...props
}: React.ComponentProps<typeof NumberInputIncrement>): React.ReactElement | null {
  return (
    <NumberInputIncrement
      className={cn(
        'relative flex shrink-0 cursor-default items-center justify-center rounded-e-[calc(var(--radius-lg)-1px)] in-data-[size=sm]:px-[calc(--spacing(2.5)-1px)] px-[calc(--spacing(3)-1px)] transition-colors pointer-coarse:after:absolute pointer-coarse:after:size-full pointer-coarse:after:min-h-11 pointer-coarse:after:min-w-11 hover:bg-accent',
        className
      )}
      {...props}
    >
      <PlusIcon />
    </NumberInputIncrement>
  )
}

export function NumberFieldInput({
  className,
  ...props
}: React.ComponentProps<typeof NumberInputControl>): React.ReactElement | null {
  return (
    <NumberInputControl
      className={cn(
        'w-full min-w-0 grow bg-transparent in-data-[size=sm]:px-[calc(--spacing(2.5)-1px)] px-[calc(--spacing(3)-1px)] text-center text-foreground tabular-nums outline-none h-7.5 in-data-[size=lg]:h-8.5 in-data-[size=sm]:h-6.5 in-data-[size=lg]:leading-8.5 in-data-[size=sm]:leading-8.5 leading-7.5',
        className
      )}
      {...props}
    />
  )
}

export function NumberFieldScrubArea({
  className,
  label,
  ...props
}: React.ComponentProps<typeof NumberInputScrubArea> & {
  label: string
}): React.ReactElement {
  const context = React.useContext(NumberFieldContext)

  if (!context) {
    throw new Error(
      'NumberFieldScrubArea must be used within a NumberField component for accessibility.'
    )
  }

  return (
    <NumberInputScrubArea
      className={cn('flex cursor-ew-resize', className)}
      {...props}
    >
      <Label className="cursor-ew-resize" htmlFor={context.fieldId}>
        {label}
      </Label>
      <NumberInputScrubAreaCursor className="drop-shadow-[0_1px_1px_#0008] filter">
        <CursorGrowIcon />
      </NumberInputScrubAreaCursor>
    </NumberInputScrubArea>
  )
}

export function CursorGrowIcon(props: React.ComponentProps<'svg'>): React.ReactElement {
  return (
    <svg
      aria-hidden="true"
      fill="black"
      height="14"
      stroke="white"
      viewBox="0 0 24 14"
      width="26"
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      <path d="M19.5 5.5L6.49737 5.51844V2L1 6.9999L6.5 12L6.49737 8.5L19.5 8.5V12L25 6.9999L19.5 2V5.5Z" />
    </svg>
  )
}
