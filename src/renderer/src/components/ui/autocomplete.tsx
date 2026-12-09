import { ChevronGrabberVerticalIcon, CloseIcon } from '@wonder-design/icons-react'
import {
  Autocomplete as AutocompleteRoot,
  AutocompleteClear as AutocompleteClearPrimitive,
  AutocompleteContent,
  AutocompleteEmpty as AutocompleteEmptyPrimitive,
  AutocompleteGroup as AutocompleteGroupPrimitive,
  AutocompleteGroupLabel as AutocompleteGroupLabelPrimitive,
  AutocompleteInput as AutocompleteInputPrimitive,
  AutocompleteItem as AutocompleteItemPrimitive,
  AutocompleteList as AutocompleteListPrimitive,
  AutocompleteSeparator as AutocompleteSeparatorPrimitive,
  AutocompleteStatus as AutocompleteStatusPrimitive,
  AutocompleteTrigger as AutocompleteTriggerPrimitive
} from '@ui-sdk/react/autocomplete'
import type React from 'react'
import { Input } from '@renderer/components/ui/input'
import { ScrollArea } from '@renderer/components/ui/scroll-area'
import { useComposerFilter } from '@renderer/hooks/use-composer-editor'
import { cn } from '@renderer/lib/utils'

export const Autocomplete: typeof AutocompleteRoot = AutocompleteRoot

export function AutocompleteInput({
  className,
  showTrigger = false,
  showClear = false,
  startAddon,
  size,
  triggerProps,
  clearProps,
  ...props
}: Omit<React.ComponentProps<typeof AutocompleteInputPrimitive>, 'size'> & {
  showTrigger?: boolean
  showClear?: boolean
  startAddon?: React.ReactNode
  size?: 'sm' | 'default' | 'lg' | number
  triggerProps?: React.ComponentProps<typeof AutocompleteTriggerPrimitive>
  clearProps?: React.ComponentProps<typeof AutocompleteClearPrimitive>
}): React.ReactElement {
  const sizeValue = size ?? 'default'

  return (
    <div
      className="relative not-has-[>*.w-full]:w-fit w-full text-foreground has-disabled:opacity-64"
      data-slot="autocomplete-input-group"
    >
      {startAddon && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 start-px z-10 flex items-center ps-[calc(--spacing(3)-1px)] opacity-80 has-[+[data-size=sm]]:ps-[calc(--spacing(2.5)-1px)] [&_svg:not([class*='size-'])]:size-4 [&_svg]:-mx-0.5"
          data-slot="autocomplete-start-addon"
        >
          {startAddon}
        </div>
      )}
      <AutocompleteInputPrimitive
        className={cn(
          startAddon &&
            'data-[size=sm]:*:data-[slot=autocomplete-input]:ps-[calc(--spacing(7)-1px)] *:data-[slot=autocomplete-input]:ps-[calc(--spacing(8)-1px)]',
          sizeValue === 'sm'
            ? 'has-[+[data-slot=autocomplete-trigger],+[data-slot=autocomplete-clear]]:*:data-[slot=autocomplete-input]:pe-6.5'
            : 'has-[+[data-slot=autocomplete-trigger],+[data-slot=autocomplete-clear]]:*:data-[slot=autocomplete-input]:pe-7',
          className
        )}
        render={<Input nativeInput size={sizeValue} />}
        {...props}
      />
      {showTrigger && (
        <AutocompleteTrigger
          className={cn(
            "absolute top-1/2 inline-flex shrink-0 -translate-y-1/2 cursor-default items-center justify-center rounded-md border border-transparent opacity-80 outline-none transition-colors pointer-coarse:after:absolute pointer-coarse:after:min-h-11 pointer-coarse:after:min-w-11 hover:opacity-100 has-[+[data-slot=autocomplete-clear]]:hidden size-7 [&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0",
            sizeValue === 'sm' ? 'end-0' : 'end-0.5'
          )}
          {...triggerProps}
        >
          <ChevronGrabberVerticalIcon className="size-5" data-slot="autocomplete-icon" size={16} />
        </AutocompleteTrigger>
      )}
      {showClear && (
        <AutocompleteClear
          className={cn(
            "absolute top-1/2 inline-flex shrink-0 -translate-y-1/2 cursor-default items-center justify-center rounded-md border border-transparent opacity-80 outline-none transition-colors pointer-coarse:after:absolute pointer-coarse:after:min-h-11 pointer-coarse:after:min-w-11 hover:opacity-100 has-[+[data-slot=autocomplete-clear]]:hidden size-7 [&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0",
            sizeValue === 'sm' ? 'end-0' : 'end-0.5'
          )}
          {...clearProps}
        >
          <CloseIcon className="size-5" size={16} />
        </AutocompleteClear>
      )}
    </div>
  )
}

export function AutocompletePopup({
  className,
  children,
  side = 'bottom',
  sideOffset = 4,
  alignOffset,
  align = 'start',
  ...props
}: React.ComponentProps<typeof AutocompleteContent>): React.ReactElement | null {
  return (
    <AutocompleteContent
      align={align}
      alignOffset={alignOffset}
      className={cn(
        'z-50 flex max-h-[min(var(--available-height),23rem)] min-w-(--anchor-width) max-w-(--available-width) origin-(--transform-origin) select-none flex-col rounded-lg border bg-popover not-dark:bg-clip-padding text-foreground shadow-lg/5 transition-[scale,opacity] before:pointer-events-none before:absolute before:inset-0 before:rounded-[calc(var(--radius-lg)-1px)] before:shadow-[0_1px_--theme(--color-black/4%)] dark:before:shadow-[0_-1px_--theme(--color-white/6%)]',
        className
      )}
      side={side}
      sideOffset={sideOffset}
      {...props}
    >
      {children}
    </AutocompleteContent>
  )
}

export function AutocompleteItem({
  className,
  children,
  ...props
}: React.ComponentProps<typeof AutocompleteItemPrimitive>): React.ReactNode {
  return (
    <AutocompleteItemPrimitive
      className={cn(
        'flex cursor-default select-none items-center rounded-sm px-2 py-1 outline-none data-disabled:pointer-events-none data-highlighted:bg-accent data-highlighted:text-accent-foreground data-disabled:opacity-64 min-h-7 text-sm',
        className
      )}
      {...props}
    >
      {children}
    </AutocompleteItemPrimitive>
  )
}

export function AutocompleteSeparator({
  className,
  ...props
}: React.ComponentProps<typeof AutocompleteSeparatorPrimitive>): React.ReactElement | null {
  return (
    <AutocompleteSeparatorPrimitive
      className={cn('mx-2 my-1 h-px bg-border last:hidden', className)}
      {...props}
    />
  )
}

export function AutocompleteGroup({
  className,
  ...props
}: React.ComponentProps<typeof AutocompleteGroupPrimitive>): React.ReactElement | null {
  return (
    <AutocompleteGroupPrimitive className={cn('[[role=group]+&]:mt-1.5', className)} {...props} />
  )
}

export function AutocompleteGroupLabel({
  className,
  ...props
}: React.ComponentProps<typeof AutocompleteGroupLabelPrimitive>): React.ReactElement | null {
  return (
    <AutocompleteGroupLabelPrimitive
      className={cn('px-2 py-1.5 font-medium text-muted-foreground text-xs', className)}
      {...props}
    />
  )
}

export function AutocompleteEmpty({
  className,
  ...props
}: React.ComponentProps<typeof AutocompleteEmptyPrimitive>): React.ReactElement | null {
  return (
    <AutocompleteEmptyPrimitive
      className={cn('not-empty:p-2 text-center text-muted-foreground text-sm', className)}
      {...props}
    />
  )
}

export function AutocompleteList({
  className,
  ...props
}: React.ComponentProps<typeof AutocompleteListPrimitive>): React.ReactElement {
  return (
    <ScrollArea overscrollContain scrollbarGutter scrollFade>
      <AutocompleteListPrimitive
        className={cn('not-empty:scroll-py-1 not-empty:p-1 in-data-overflow-y:pe-3', className)}
        {...props}
      />
    </ScrollArea>
  )
}

export function AutocompleteClear({
  className,
  ...props
}: React.ComponentProps<typeof AutocompleteClearPrimitive>): React.ReactElement | null {
  return (
    <AutocompleteClearPrimitive
      className={cn(
        "absolute end-0.5 top-1/2 inline-flex shrink-0 -translate-y-1/2 cursor-default items-center justify-center rounded-md border border-transparent opacity-80 outline-none transition-[color,background-color,box-shadow,opacity] pointer-coarse:after:absolute pointer-coarse:after:min-h-11 pointer-coarse:after:min-w-11 hover:opacity-100 size-7 [&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0",
        className
      )}
      {...props}
    >
      <CloseIcon className="size-5" size={16} />
    </AutocompleteClearPrimitive>
  )
}

export function AutocompleteStatus({
  className,
  ...props
}: React.ComponentProps<typeof AutocompleteStatusPrimitive>): React.ReactElement | null {
  return (
    <AutocompleteStatusPrimitive
      className={cn(
        'px-3 py-2 font-medium text-muted-foreground text-xs empty:m-0 empty:p-0',
        className
      )}
      {...props}
    />
  )
}

export function AutocompleteTrigger({
  className,
  children,
  ...props
}: React.ComponentProps<typeof AutocompleteTriggerPrimitive>): React.ReactElement | null {
  return (
    <AutocompleteTriggerPrimitive className={className} {...props}>
      {children}
    </AutocompleteTriggerPrimitive>
  )
}

export const useAutocompleteFilter: typeof useComposerFilter = useComposerFilter
