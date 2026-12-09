import { ChevronGrabberVerticalIcon, CloseIcon } from '@wonder-design/icons-react'
import {
  Combobox as ComboboxRoot,
  ComboboxChip as ComboboxChipPrimitive,
  ComboboxChipRemove as ComboboxChipRemovePrimitive,
  ComboboxChips as ComboboxChipsPrimitive,
  ComboboxClear as ComboboxClearPrimitive,
  ComboboxContent,
  ComboboxEmpty as ComboboxEmptyPrimitive,
  ComboboxGroup as ComboboxGroupPrimitive,
  ComboboxGroupLabel as ComboboxGroupLabelPrimitive,
  ComboboxInput as ComboboxInputPrimitive,
  ComboboxItem as ComboboxItemPrimitive,
  ComboboxItemIndicator,
  ComboboxList as ComboboxListPrimitive,
  ComboboxSeparator as ComboboxSeparatorPrimitive,
  ComboboxStatus as ComboboxStatusPrimitive,
  ComboboxTrigger as ComboboxTriggerPrimitive,
  ComboboxValue
} from '@ui-sdk/react/combobox'
import React from 'react'
import { Input } from '@renderer/components/ui/input'
import { ScrollArea } from '@renderer/components/ui/scroll-area'
import { useComposerFilter } from '@renderer/hooks/use-composer-editor'
import { cn } from '@renderer/lib/utils'

export const ComboboxContext: React.Context<{
  chipsElement: HTMLDivElement | null
  setChipsElement: (node: HTMLDivElement | null) => void
  multiple: boolean
}> = React.createContext<{
  chipsElement: HTMLDivElement | null
  setChipsElement: (node: HTMLDivElement | null) => void
  multiple: boolean
}>({
  chipsElement: null,
  setChipsElement: () => {},
  multiple: false
})

export function Combobox<T = string, Multiple extends boolean | undefined = false>(
  props: React.ComponentProps<typeof ComboboxRoot<T, Multiple>>
): React.ReactElement {
  const [chipsElement, setChipsElement] = React.useState<HTMLDivElement | null>(null)
  return (
    <ComboboxContext.Provider
      value={{ chipsElement, setChipsElement, multiple: Boolean(props.multiple) }}
    >
      {React.createElement(ComboboxRoot<T, Multiple>, props)}
    </ComboboxContext.Provider>
  )
}

export function ComboboxChipsInput({
  className,
  size,
  ...props
}: Omit<React.ComponentProps<typeof ComboboxInputPrimitive>, 'size'> & {
  size?: 'sm' | 'default' | 'lg' | number
}): React.ReactElement | null {
  const sizeValue = size ?? 'default'

  return (
    <ComboboxInputPrimitive
      className={cn(
        'min-w-12 flex-1 text-foreground outline-none text-sm [[data-slot=combobox-chip]+&]:ps-0.5',
        sizeValue === 'sm' ? 'ps-1.5' : 'ps-2',
        className
      )}
      data-size={typeof sizeValue === 'string' ? sizeValue : undefined}
      data-slot="combobox-chips-input"
      {...props}
    />
  )
}

export function ComboboxInput({
  className,
  showTrigger = true,
  showClear = false,
  startAddon,
  size,
  triggerProps,
  clearProps,
  ...props
}: Omit<React.ComponentProps<typeof ComboboxInputPrimitive>, 'size'> & {
  showTrigger?: boolean
  showClear?: boolean
  startAddon?: React.ReactNode
  size?: 'sm' | 'default' | 'lg' | number
  triggerProps?: React.ComponentProps<typeof ComboboxTriggerPrimitive>
  clearProps?: React.ComponentProps<typeof ComboboxClearPrimitive>
}): React.ReactElement {
  const sizeValue = size ?? 'default'

  return (
    <div
      className="relative not-has-[>*.w-full]:w-fit w-full text-foreground has-disabled:opacity-64"
      data-slot="combobox-input-group"
    >
      {startAddon && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 start-px z-10 flex items-center ps-[calc(--spacing(3)-1px)] opacity-80 has-[+[data-size=sm]]:ps-[calc(--spacing(2.5)-1px)] [&_svg:not([class*='size-'])]:size-4 [&_svg]:-mx-0.5"
          data-slot="combobox-start-addon"
        >
          {startAddon}
        </div>
      )}
      <ComboboxInputPrimitive
        className={cn(
          startAddon &&
            'data-[size=sm]:*:data-[slot=combobox-input]:ps-[calc(--spacing(7)-1px)] *:data-[slot=combobox-input]:ps-[calc(--spacing(8)-1px)]',
          sizeValue === 'sm'
            ? 'has-[+[data-slot=combobox-trigger],+[data-slot=combobox-clear]]:*:data-[slot=combobox-input]:pe-6.5'
            : 'has-[+[data-slot=combobox-trigger],+[data-slot=combobox-clear]]:*:data-[slot=combobox-input]:pe-7',
          className
        )}
        render={<Input className="has-disabled:opacity-100" nativeInput size={sizeValue} />}
        {...props}
      />
      {showTrigger && (
        <ComboboxTrigger
          className={cn(
            "absolute top-1/2 inline-flex shrink-0 -translate-y-1/2 cursor-default items-center justify-center rounded-md border border-transparent opacity-80 outline-none transition-opacity pointer-coarse:after:absolute pointer-coarse:after:min-h-11 pointer-coarse:after:min-w-11 hover:opacity-100 has-[+[data-slot=combobox-clear]]:hidden size-7 [&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0",
            sizeValue === 'sm' ? 'end-0' : 'end-0.5'
          )}
          {...triggerProps}
        >
          <ChevronGrabberVerticalIcon className="size-5" data-slot="combobox-icon" size={16} />
        </ComboboxTrigger>
      )}
      {showClear && (
        <ComboboxClear
          className={cn(
            "absolute top-1/2 inline-flex shrink-0 -translate-y-1/2 cursor-default items-center justify-center rounded-md border border-transparent opacity-80 outline-none transition-opacity pointer-coarse:after:absolute pointer-coarse:after:min-h-11 pointer-coarse:after:min-w-11 hover:opacity-100 has-[+[data-slot=combobox-clear]]:hidden size-7 [&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0",
            sizeValue === 'sm' ? 'end-0' : 'end-0.5'
          )}
          {...clearProps}
        >
          <CloseIcon className="size-5" size={16} />
        </ComboboxClear>
      )}
    </div>
  )
}

export function ComboboxTrigger({
  className,
  children,
  ...props
}: React.ComponentProps<typeof ComboboxTriggerPrimitive>): React.ReactElement | null {
  return (
    <ComboboxTriggerPrimitive className={className} {...props}>
      {children}
    </ComboboxTriggerPrimitive>
  )
}

export function ComboboxPopup({
  className,
  children,
  side = 'bottom',
  sideOffset = 4,
  alignOffset,
  align = 'start',
  anchor: anchorProp,
  ...props
}: React.ComponentProps<typeof ComboboxContent>): React.ReactElement | null {
  const { chipsElement } = React.useContext(ComboboxContext)
  const anchor = anchorProp ?? chipsElement ?? undefined

  return (
    <ComboboxContent
      align={align}
      alignOffset={alignOffset}
      anchor={anchor}
      className={cn(
        'z-50 flex max-h-[min(var(--available-height),23rem)] min-w-(--anchor-width) max-w-(--available-width) origin-(--transform-origin) select-none flex-col rounded-lg border bg-popover not-dark:bg-clip-padding text-foreground shadow-lg/5 transition-[scale,opacity] before:pointer-events-none before:absolute before:inset-0 before:rounded-[calc(var(--radius-lg)-1px)] before:shadow-[0_1px_--theme(--color-black/4%)] dark:before:shadow-[0_-1px_--theme(--color-white/6%)]',
        className
      )}
      side={side}
      sideOffset={sideOffset}
      {...props}
    >
      {children}
    </ComboboxContent>
  )
}

export function ComboboxItem<T = string>({
  className,
  children,
  ...props
}: React.ComponentProps<typeof ComboboxItemPrimitive<T>> & {
  children?: React.ReactNode
}): React.ReactNode {
  return (
    <ComboboxItemPrimitive
      className={cn(
        "grid in-data-[side=none]:min-w-[calc(var(--anchor-width)+1.25rem)] cursor-default grid-cols-[1rem_minmax(0,1fr)] items-center gap-2 rounded-sm py-1 ps-2 pe-4 outline-none data-disabled:pointer-events-none data-highlighted:bg-accent data-highlighted:text-accent-foreground data-disabled:opacity-64 min-h-7 text-sm [&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0",
        className
      )}
      {...props}
    >
      <ComboboxItemIndicator className="col-start-1">
        <svg
          aria-hidden="true"
          fill="none"
          height="24"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="2"
          viewBox="0 0 24 24"
          width="24"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path d="M5.252 12.7 10.2 18.63 18.748 5.37" />
        </svg>
      </ComboboxItemIndicator>
      <div className="wrap-anywhere col-start-2 min-w-0">{children}</div>
    </ComboboxItemPrimitive>
  )
}

export function ComboboxSeparator({
  className,
  ...props
}: React.ComponentProps<typeof ComboboxSeparatorPrimitive>): React.ReactElement | null {
  return (
    <ComboboxSeparatorPrimitive
      className={cn('mx-2 my-1 h-px bg-border last:hidden', className)}
      {...props}
    />
  )
}

export function ComboboxGroup({
  className,
  ...props
}: React.ComponentProps<typeof ComboboxGroupPrimitive>): React.ReactElement | null {
  return <ComboboxGroupPrimitive className={cn('[[role=group]+&]:mt-1.5', className)} {...props} />
}

export function ComboboxGroupLabel({
  className,
  ...props
}: React.ComponentProps<typeof ComboboxGroupLabelPrimitive>): React.ReactElement | null {
  return (
    <ComboboxGroupLabelPrimitive
      className={cn('px-2 py-1.5 font-medium text-muted-foreground text-xs', className)}
      {...props}
    />
  )
}

export function ComboboxEmpty({
  className,
  ...props
}: React.ComponentProps<typeof ComboboxEmptyPrimitive>): React.ReactElement | null {
  return (
    <ComboboxEmptyPrimitive
      className={cn('not-empty:p-2 text-center text-muted-foreground text-sm', className)}
      {...props}
    />
  )
}

export function ComboboxList({
  className,
  ...props
}: React.ComponentProps<typeof ComboboxListPrimitive>): React.ReactElement {
  return (
    <ScrollArea overscrollContain scrollbarGutter scrollFade>
      <ComboboxListPrimitive
        className={cn(
          'not-empty:scroll-py-1 not-empty:px-1 not-empty:py-1 in-data-overflow-y:pe-3',
          className
        )}
        {...props}
      />
    </ScrollArea>
  )
}

export function ComboboxClear({
  className,
  ...props
}: React.ComponentProps<typeof ComboboxClearPrimitive>): React.ReactElement | null {
  return <ComboboxClearPrimitive className={className} {...props} />
}

export function ComboboxStatus({
  className,
  ...props
}: React.ComponentProps<typeof ComboboxStatusPrimitive>): React.ReactElement | null {
  return (
    <ComboboxStatusPrimitive
      className={cn(
        'px-3 py-2 font-medium text-muted-foreground text-xs empty:m-0 empty:p-0',
        className
      )}
      {...props}
    />
  )
}

export function ComboboxChips({
  className,
  children,
  startAddon,
  ...props
}: React.ComponentProps<typeof ComboboxChipsPrimitive> & {
  startAddon?: React.ReactNode
  children?: React.ReactNode
}): React.ReactElement | null {
  const { setChipsElement } = React.useContext(ComboboxContext)

  return (
    <ComboboxChipsPrimitive
      className={cn(
        'relative inline-flex w-full flex-wrap gap-1 rounded-lg border border-input bg-background not-dark:bg-clip-padding p-[calc(--spacing(1)-1px)] shadow-xs/5 outline-none transition-shadow before:pointer-events-none before:absolute before:inset-px before:rounded-[calc(var(--radius-lg)-1px)] not-has-disabled:not-aria-invalid:before:shadow-[0_1px_--theme(--color-black/4%)] has-disabled:pointer-events-none has-aria-invalid:border-destructive/36 has-disabled:opacity-64 has-[:disabled,[aria-invalid]]:shadow-none focus-within:has-aria-invalid:border-destructive/64 min-h-8 text-sm has-data-[size=lg]:min-h-9 has-data-[size=sm]:min-h-7 *:min-h-6 has-data-[size=lg]:*:min-h-7 has-data-[size=sm]:*:min-h-5 dark:not-has-disabled:bg-input/32 dark:not-has-disabled:not-aria-invalid:before:shadow-[0_-1px_--theme(--color-white/6%)]',
        className
      )}
      ref={setChipsElement}
      {...props}
    >
      {startAddon && (
        <div
          aria-hidden="true"
          className="flex shrink-0 items-center ps-2 opacity-80 has-[~[data-size=sm]]:has-[+[data-slot=combobox-chip]]:pe-1.5 has-[~[data-size=sm]]:ps-1.5 has-[+[data-slot=combobox-chip]]:pe-2 [&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:-ms-0.5 [&_svg]:-me-1.5"
          data-slot="combobox-start-addon"
        >
          {startAddon}
        </div>
      )}
      {children}
    </ComboboxChipsPrimitive>
  )
}

export function ComboboxChip<T = string>({
  children,
  removeProps,
  ...props
}: React.ComponentProps<typeof ComboboxChipPrimitive<T>> & {
  removeProps?: React.ComponentProps<typeof ComboboxChipRemovePrimitive>
  children?: React.ReactNode
}): React.ReactElement {
  return (
    <ComboboxChipPrimitive
      className="flex items-center rounded-[calc(var(--radius-md)-1px)] bg-accent ps-2 font-medium text-accent-foreground outline-none text-xs/(--text-xs--line-height) [&_svg:not([class*='size-'])]:size-3.5"
      {...props}
    >
      {children}
      <ComboboxChipRemove {...removeProps} />
    </ComboboxChipPrimitive>
  )
}

export function ComboboxChipRemove(
  props: React.ComponentProps<typeof ComboboxChipRemovePrimitive>
): React.ReactElement | null {
  return (
    <ComboboxChipRemovePrimitive
      className="h-full shrink-0 cursor-default px-1.5 opacity-80 hover:opacity-100 [&_svg:not([class*='size-'])]:size-3.5"
      {...props}
    >
      <CloseIcon className="size-4" size={16} />
    </ComboboxChipRemovePrimitive>
  )
}

export { ComboboxValue }
export const useComboboxFilter: typeof useComposerFilter = useComposerFilter
