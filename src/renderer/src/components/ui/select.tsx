import { ChevronDownIcon, ChevronGrabberVerticalIcon } from '@wonder-design/icons-react'
import {
  createSelectController,
  Select as SelectRoot,
  SelectContent as SelectContentPrimitive,
  SelectGroup as SelectGroupPrimitive,
  SelectGroupLabel as SelectGroupLabelPrimitive,
  SelectItem as SelectItemPrimitive,
  SelectItemIcon,
  SelectItemIndicator,
  SelectItemText,
  SelectLabel as SelectLabelPrimitive,
  SelectSeparator as SelectSeparatorPrimitive,
  SelectTrigger as SelectTriggerPrimitive,
  SelectValue as SelectValuePrimitive
} from '@ui-sdk/react/select'
import { cva } from 'class-variance-authority'
import type { VariantProps } from 'class-variance-authority'
import type React from 'react'
import { ScrollArea } from '@renderer/components/ui/scroll-area'
import { renderElement } from '@renderer/lib/render-element'
import type { RenderElementProps } from '@renderer/lib/render-element'
import { cn } from '@renderer/lib/utils'

export const Select: typeof SelectRoot = SelectRoot

export const selectTriggerVariants = cva(
  'relative inline-flex w-full min-w-36 select-none items-center justify-between gap-2 rounded-lg border border-input bg-background not-dark:bg-clip-padding px-[calc(--spacing(3)-1px)] text-left text-foreground shadow-xs/5 outline-none transition-shadow before:pointer-events-none before:absolute before:inset-px before:rounded-[calc(var(--radius-lg)-1px)] not-data-disabled:not-aria-invalid:not-data-pressed:before:shadow-[0_1px_--theme(--color-black/4%)] pointer-coarse:after:absolute pointer-coarse:after:size-full pointer-coarse:after:min-h-11 aria-invalid:border-destructive/36 focus-visible:aria-invalid:border-destructive/64 data-disabled:pointer-events-none data-disabled:opacity-64 min-h-8 text-sm dark:bg-input/32 dark:not-data-disabled:not-aria-invalid:not-data-pressed:before:shadow-[0_-1px_--theme(--color-white/6%)] [&_svg]:pointer-events-none [&_svg]:shrink-0 [[data-disabled],[aria-invalid],[data-pressed]]:shadow-none',
  {
    defaultVariants: {
      size: 'default',
      variant: 'default'
    },
    variants: {
      size: {
        default: '',
        lg: 'min-h-9',
        sm: 'gap-1.5 px-[calc(--spacing(2.5)-1px)] min-h-7'
      },
      variant: {
        default: '',
        ghost:
          'border-transparent bg-transparent text-muted-foreground shadow-none before:hidden hover:bg-accent hover:text-foreground dark:bg-transparent'
      }
    }
  }
)

export const selectTriggerIconClassName = '-me-1 opacity-80 size-5'

export interface SelectButtonProps extends RenderElementProps<'button'> {
  size?: VariantProps<typeof selectTriggerVariants>['size']
}

export function SelectButton({
  className,
  size,
  render,
  children,
  ...props
}: SelectButtonProps): React.ReactElement {
  return renderElement('button', {
    ...props,
    children: (
      <>
        <span className="flex-1 truncate in-data-placeholder:text-muted-foreground/72">
          {children}
        </span>
        <ChevronGrabberVerticalIcon className={selectTriggerIconClassName} size={16} />
      </>
    ),
    className: cn(selectTriggerVariants({ size }), 'min-w-0', className),
    'data-slot': 'select-button',
    render,
    type: render ? undefined : 'button'
  })
}

export function SelectTrigger({
  className,
  size = 'default',
  variant = 'default',
  children,
  ...props
}: React.ComponentProps<typeof SelectTriggerPrimitive> &
  VariantProps<typeof selectTriggerVariants> & {
    children?: React.ReactNode
  }): React.ReactElement {
  return (
    <SelectTriggerPrimitive
      className={cn(selectTriggerVariants({ size, variant }), className)}
      {...props}
    >
      {children}
      <span aria-hidden="true" data-slot="select-icon">
        {variant === 'ghost' ? (
          <ChevronDownIcon className="size-4 opacity-60" size={16} />
        ) : (
          <ChevronGrabberVerticalIcon className={selectTriggerIconClassName} size={16} />
        )}
      </span>
    </SelectTriggerPrimitive>
  )
}

export function SelectValue({
  className,
  ...props
}: React.ComponentProps<typeof SelectValuePrimitive>): React.ReactElement {
  return (
    <SelectValuePrimitive
      className={cn('flex-1 truncate data-placeholder:text-muted-foreground', className)}
      {...props}
    />
  )
}

export function SelectPopup({
  className,
  children,
  side = 'bottom',
  sideOffset = 4,
  align = 'start',
  alignOffset = 0,
  alignItemWithTrigger = true,
  ...props
}: React.ComponentProps<typeof SelectContentPrimitive> & {
  children?: React.ReactNode
}): React.ReactElement | null {
  return (
    <SelectContentPrimitive
      align={align}
      alignItemWithTrigger={alignItemWithTrigger}
      alignOffset={alignOffset}
      className="z-50 min-w-(--anchor-width) origin-(--transform-origin) select-none rounded-lg border bg-popover not-dark:bg-clip-padding text-foreground shadow-lg/5 outline-none before:pointer-events-none before:absolute before:inset-0 before:rounded-[calc(var(--radius-lg)-1px)] before:shadow-[0_1px_--theme(--color-black/4%)] dark:before:shadow-[0_-1px_--theme(--color-white/6%)]"
      side={side}
      sideOffset={sideOffset}
      {...props}
    >
      <ScrollArea
        className="h-auto! max-h-(--available-height) **:data-[slot=scroll-area-viewport]:h-auto! **:data-[slot=scroll-area-viewport]:max-h-(--available-height)"
        scrollFade
      >
        <div className={cn('p-1', className)} data-slot="select-list">
          {children}
        </div>
      </ScrollArea>
    </SelectContentPrimitive>
  )
}

export function SelectItem<T = string>({
  className,
  children,
  icon,
  ...props
}: React.ComponentProps<typeof SelectItemPrimitive<T>> & {
  children?: React.ReactNode
  icon?: React.ReactNode
}): React.ReactNode {
  return (
    <SelectItemPrimitive
      className={cn(
        "grid in-data-[side=none]:min-w-[calc(var(--anchor-width)+1.25rem)] cursor-default grid-cols-[1rem_minmax(0,1fr)] items-center gap-2 rounded-sm py-1 ps-2 pe-4 outline-none data-disabled:pointer-events-none data-highlighted:bg-accent data-highlighted:text-accent-foreground data-disabled:opacity-64 min-h-7 text-sm [&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0",
        icon && 'grid-cols-[1rem_1rem_minmax(0,1fr)]',
        className
      )}
      {...props}
    >
      <SelectItemIndicator className="col-start-1">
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
      </SelectItemIndicator>
      {icon ? (
        <SelectItemIcon className="col-start-2 row-start-1 inline-flex items-center justify-center">
          {icon}
        </SelectItemIcon>
      ) : null}
      <SelectItemText
        className={cn('wrap-anywhere row-start-1 min-w-0', icon ? 'col-start-3' : 'col-start-2')}
      >
        {children}
      </SelectItemText>
    </SelectItemPrimitive>
  )
}

export function SelectSeparator({
  className,
  ...props
}: React.ComponentProps<typeof SelectSeparatorPrimitive>): React.ReactElement | null {
  return (
    <SelectSeparatorPrimitive className={cn('mx-2 my-1 h-px bg-border', className)} {...props} />
  )
}

export function SelectGroup(
  props: React.ComponentProps<typeof SelectGroupPrimitive>
): React.ReactElement | null {
  return <SelectGroupPrimitive {...props} />
}

export function SelectLabel({
  className,
  ...props
}: React.ComponentProps<typeof SelectLabelPrimitive>): React.ReactElement | null {
  return (
    <SelectLabelPrimitive
      className={cn(
        'not-in-data-[slot=field]:mb-2 inline-flex cursor-default items-center gap-2 font-medium text-foreground text-sm/4',
        className
      )}
      {...props}
    />
  )
}

export function SelectGroupLabel(
  props: React.ComponentProps<typeof SelectGroupLabelPrimitive>
): React.ReactElement | null {
  return (
    <SelectGroupLabelPrimitive
      className="px-2 py-1.5 font-medium text-muted-foreground text-xs"
      {...props}
    />
  )
}

export { createSelectController, SelectPopup as SelectContent }
