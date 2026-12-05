import { CaretRightIcon } from '@phosphor-icons/react/dist/csr/CaretRight'
import {
  createMenuController,
  Menu as MenuRoot,
  MenuCheckboxItem as MenuCheckboxItemPrimitive,
  MenuContent as MenuContentPrimitive,
  MenuGroup as MenuGroupPrimitive,
  MenuGroupLabel as MenuGroupLabelPrimitive,
  MenuItem as MenuItemPrimitive,
  MenuItemIndicator,
  MenuRadioGroup as MenuRadioGroupPrimitive,
  MenuRadioItem as MenuRadioItemPrimitive,
  MenuSeparator as MenuSeparatorPrimitive,
  MenuShortcut as MenuShortcutPrimitive,
  MenuSub as MenuSubPrimitive,
  MenuSubTrigger as MenuSubTriggerPrimitive,
  MenuTrigger as MenuTriggerPrimitive
} from '@ui-sdk/react/menu'
import type { MenuSubContent as MenuSubContentPrimitive } from '@ui-sdk/react/menu'
import type React from 'react'
import { ScrollArea } from '@renderer/components/ui/scroll-area'
import { cn } from '@renderer/lib/utils'

export const MenuCreateHandle: typeof createMenuController = createMenuController

export const Menu: typeof MenuRoot = MenuRoot

export function MenuTrigger({
  className,
  children,
  ...props
}: React.ComponentProps<typeof MenuTriggerPrimitive>): React.ReactElement {
  return (
    <MenuTriggerPrimitive className={className} {...props}>
      {children}
    </MenuTriggerPrimitive>
  )
}

export function MenuPopup({
  children,
  className,
  sideOffset = 4,
  align = 'center',
  side = 'bottom',
  ...props
}: React.ComponentProps<typeof MenuContentPrimitive> & {
  children?: React.ReactNode
}): React.ReactElement | null {
  return (
    <MenuContentPrimitive
      align={align}
      className={cn(
        "relative z-50 flex not-[class*='w-']:min-w-32 origin-(--transform-origin) rounded-lg border bg-popover not-dark:bg-clip-padding shadow-lg/5 outline-none before:pointer-events-none before:absolute before:inset-0 before:rounded-[calc(var(--radius-lg)-1px)] before:shadow-[0_1px_--theme(--color-black/4%)] focus:outline-none dark:before:shadow-[0_-1px_--theme(--color-white/6%)]",
        className
      )}
      side={side}
      sideOffset={sideOffset}
      {...props}
    >
      <ScrollArea
        className="h-auto! max-h-(--available-height) w-full **:data-[slot=scroll-area-viewport]:h-auto! **:data-[slot=scroll-area-viewport]:max-h-(--available-height)"
        scrollFade
      >
        <div className="p-1">{children}</div>
      </ScrollArea>
    </MenuContentPrimitive>
  )
}

export function MenuGroup(
  props: React.ComponentProps<typeof MenuGroupPrimitive>
): React.ReactElement {
  return <MenuGroupPrimitive {...props} />
}

export function MenuItem({
  className,
  inset,
  variant = 'default',
  destructive,
  ...props
}: React.ComponentProps<typeof MenuItemPrimitive> & {
  inset?: boolean
  variant?: 'default' | 'destructive'
}): React.ReactElement | null {
  const isDestructive = destructive ?? variant === 'destructive'

  return (
    <MenuItemPrimitive
      className={cn(
        "flex cursor-default select-none items-center gap-2 rounded-sm px-2 py-1 text-foreground outline-none data-disabled:pointer-events-none data-highlighted:bg-accent data-inset:ps-8 data-[variant=destructive]:text-destructive-foreground data-highlighted:text-accent-foreground data-disabled:opacity-64 min-h-7 text-sm [&>svg:not([class*='opacity-'])]:opacity-80 [&>svg:not([class*='size-'])]:size-4 [&>svg]:pointer-events-none [&>svg]:-mx-0.5 [&>svg]:shrink-0",
        className
      )}
      data-inset={inset}
      data-variant={isDestructive ? 'destructive' : 'default'}
      destructive={isDestructive}
      {...props}
    />
  )
}

export function MenuCheckboxItem({
  className,
  children,
  checked,
  variant = 'default',
  ...props
}: React.ComponentProps<typeof MenuCheckboxItemPrimitive> & {
  variant?: 'default' | 'switch'
  children?: React.ReactNode
}): React.ReactElement {
  return (
    <MenuCheckboxItemPrimitive
      checked={checked}
      className={cn(
        "grid in-data-[side=none]:min-w-[calc(var(--anchor-width)+1.25rem)] cursor-default items-center gap-2 rounded-sm py-1 ps-2 text-foreground outline-none data-disabled:pointer-events-none data-highlighted:bg-accent data-highlighted:text-accent-foreground data-disabled:opacity-64 min-h-7 text-sm [&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0",
        variant === 'switch' ? 'grid-cols-[1fr_auto] gap-4 pe-1.5' : 'grid-cols-[.75rem_1fr] pe-4',
        className
      )}
      {...props}
    >
      {variant === 'switch' ? (
        <>
          <span className="col-start-1">{children}</span>
          <MenuItemIndicator
            className="inset-shadow-[0_1px_--theme(--color-black/4%)] inline-flex h-[calc(var(--thumb-size)+2px)] w-[calc(var(--thumb-size)*2-2px)] shrink-0 items-center rounded-full p-px outline-none transition-[background-color,box-shadow] duration-200 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background data-checked:bg-primary data-unchecked:bg-input data-disabled:opacity-64 [--thumb-size:--spacing(3)]"
            keepMounted
          >
            <span className="pointer-events-none block aspect-square h-full in-[[data-slot=menu-checkbox-item][data-checked]]:origin-[var(--thumb-size)_50%] origin-left in-[[data-slot=menu-checkbox-item][data-checked]]:translate-x-[calc(var(--thumb-size)-4px)] in-[[data-slot=menu-checkbox-item]:active]:not-data-disabled:scale-x-110 in-[[data-slot=menu-checkbox-item]:active]:rounded-[var(--thumb-size)/calc(var(--thumb-size)*1.10)] rounded-(--thumb-size) bg-background shadow-sm/5 will-change-transform [transition:translate_.15s,border-radius_.15s,scale_.1s_.1s,transform-origin_.15s] rtl:in-[[data-slot=menu-checkbox-item][data-checked]]:origin-left rtl:origin-right rtl:in-[[data-slot=menu-checkbox-item][data-checked]]:-translate-x-[calc(var(--thumb-size)-4px)]" />
          </MenuItemIndicator>
        </>
      ) : (
        <>
          <MenuItemIndicator className="col-start-1 -ms-0.5">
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
          </MenuItemIndicator>
          <span className="col-start-2">{children}</span>
        </>
      )}
    </MenuCheckboxItemPrimitive>
  )
}

export function MenuRadioGroup<T extends string = string>(
  props: React.ComponentProps<typeof MenuRadioGroupPrimitive<T>>
): React.ReactElement | null {
  return <MenuRadioGroupPrimitive {...props} />
}

export function MenuRadioItem({
  className,
  children,
  ...props
}: React.ComponentProps<typeof MenuRadioItemPrimitive> & {
  children?: React.ReactNode
}): React.ReactElement {
  return (
    <MenuRadioItemPrimitive
      className={cn(
        "grid in-data-[side=none]:min-w-[calc(var(--anchor-width)+1.25rem)] cursor-default grid-cols-[.75rem_1fr] items-center gap-2 rounded-sm py-1 ps-2 pe-4 text-foreground outline-none data-disabled:pointer-events-none data-highlighted:bg-accent data-highlighted:text-accent-foreground data-disabled:opacity-64 min-h-7 text-sm [&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0",
        className
      )}
      {...props}
    >
      <MenuItemIndicator className="col-start-1 -ms-0.5">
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
      </MenuItemIndicator>
      <span className="col-start-2">{children}</span>
    </MenuRadioItemPrimitive>
  )
}

export function MenuGroupLabel({
  className,
  inset,
  ...props
}: React.ComponentProps<typeof MenuGroupLabelPrimitive> & {
  inset?: boolean
}): React.ReactElement | null {
  return (
    <MenuGroupLabelPrimitive
      className={cn(
        'px-2 py-1.5 font-medium text-muted-foreground text-xs data-inset:ps-8',
        className
      )}
      data-inset={inset}
      {...props}
    />
  )
}

export function MenuSeparator({
  className,
  ...props
}: React.ComponentProps<typeof MenuSeparatorPrimitive>): React.ReactElement | null {
  return <MenuSeparatorPrimitive className={cn('mx-2 my-1 h-px bg-border', className)} {...props} />
}

export function MenuShortcut({
  className,
  ...props
}: React.ComponentProps<typeof MenuShortcutPrimitive>): React.ReactElement | null {
  return (
    <MenuShortcutPrimitive
      className={cn(
        'ms-auto font-medium font-sans text-muted-foreground/72 text-xs tracking-widest',
        className
      )}
      {...props}
    />
  )
}

export function MenuSub(props: React.ComponentProps<typeof MenuSubPrimitive>): React.ReactElement {
  return <MenuSubPrimitive {...props} />
}

export function MenuSubTrigger({
  className,
  inset,
  children,
  ...props
}: React.ComponentProps<typeof MenuSubTriggerPrimitive> & {
  inset?: boolean
  children?: React.ReactNode
}): React.ReactElement | null {
  return (
    <MenuSubTriggerPrimitive
      className={cn(
        "flex items-center gap-2 rounded-sm px-2 py-1 text-foreground outline-none data-disabled:pointer-events-none data-highlighted:bg-accent data-open:bg-accent data-inset:ps-8 data-highlighted:text-accent-foreground data-open:text-accent-foreground data-disabled:opacity-64 min-h-7 text-sm [&>svg:not(:last-child)]:-mx-0.5 [&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none",
        className
      )}
      data-inset={inset}
      {...props}
    >
      {children}
      <CaretRightIcon className="ms-auto -me-0.5 opacity-80" />
    </MenuSubTriggerPrimitive>
  )
}

export function MenuSubPopup({
  className,
  sideOffset = 0,
  alignOffset,
  align = 'start',
  ...props
}: React.ComponentProps<typeof MenuSubContentPrimitive> & {
  children?: React.ReactNode
}): React.ReactElement | null {
  const defaultAlignOffset = align !== 'center' ? -5 : undefined

  return (
    <MenuPopup
      align={align}
      alignOffset={alignOffset ?? defaultAlignOffset}
      className={className}
      data-slot="menu-sub-content"
      side="inline-end"
      sideOffset={sideOffset}
      {...props}
    />
  )
}

export {
  MenuCreateHandle as DropdownMenuCreateHandle,
  Menu as DropdownMenu,
  MenuTrigger as DropdownMenuTrigger,
  MenuPopup as DropdownMenuContent,
  MenuGroup as DropdownMenuGroup,
  MenuItem as DropdownMenuItem,
  MenuCheckboxItem as DropdownMenuCheckboxItem,
  MenuRadioGroup as DropdownMenuRadioGroup,
  MenuRadioItem as DropdownMenuRadioItem,
  MenuGroupLabel as DropdownMenuLabel,
  MenuSeparator as DropdownMenuSeparator,
  MenuShortcut as DropdownMenuShortcut,
  MenuSub as DropdownMenuSub,
  MenuSubTrigger as DropdownMenuSubTrigger,
  MenuSubPopup as DropdownMenuSubContent
}
