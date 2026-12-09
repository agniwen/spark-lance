import { CloseIcon } from '@wonder-design/icons-react'
import {
  Drawer as DrawerRoot,
  DrawerBackdrop as DrawerBackdropPrimitive,
  DrawerClose as DrawerClosePrimitive,
  DrawerContent as DrawerContentPrimitive,
  DrawerDescription as DrawerDescriptionPrimitive,
  DrawerTitle as DrawerTitlePrimitive,
  DrawerTrigger as DrawerTriggerPrimitive
} from '@ui-sdk/react/drawer'
import type React from 'react'
import { Button } from '@renderer/components/ui/button'
import { ScrollArea } from '@renderer/components/ui/scroll-area'
import { renderElement } from '@renderer/lib/render-element'
import type { RenderElementProps } from '@renderer/lib/render-element'
import { cn } from '@renderer/lib/utils'

export const Sheet: typeof DrawerRoot = DrawerRoot

export function SheetTrigger(
  props: React.ComponentProps<typeof DrawerTriggerPrimitive>
): React.ReactElement {
  return <DrawerTriggerPrimitive {...props} />
}

export function SheetClose(
  props: React.ComponentProps<typeof DrawerClosePrimitive>
): React.ReactElement | null {
  return <DrawerClosePrimitive {...props} />
}

export function SheetBackdrop({
  className,
  ...props
}: React.ComponentProps<typeof DrawerBackdropPrimitive>): React.ReactElement | null {
  return (
    <DrawerBackdropPrimitive
      className={cn(
        'fixed inset-0 z-50 bg-black/32 backdrop-blur-sm transition-all duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0 supports-[-webkit-touch-callout:none]:absolute',
        className
      )}
      {...props}
    />
  )
}

export function SheetPopup({
  className,
  children,
  showCloseButton = true,
  side = 'right',
  variant = 'default',
  closeProps,
  ...props
}: React.ComponentProps<typeof DrawerContentPrimitive> & {
  showCloseButton?: boolean
  side?: 'right' | 'left' | 'top' | 'bottom'
  variant?: 'default' | 'inset'
  closeProps?: React.ComponentProps<typeof DrawerClosePrimitive>
  children?: React.ReactNode
}): React.ReactElement {
  return (
    <>
      <SheetBackdrop />
      <DrawerContentPrimitive
        className={cn(
          'fixed z-50 flex max-h-full min-h-0 w-full min-w-0 flex-col bg-popover not-dark:bg-clip-padding text-popover-foreground shadow-lg/5 transition-[opacity,translate] duration-200 ease-in-out will-change-transform before:pointer-events-none before:absolute before:inset-0 before:shadow-[0_1px_--theme(--color-black/4%)] data-ending-style:opacity-0 data-starting-style:opacity-0 max-sm:before:hidden dark:before:shadow-[0_-1px_--theme(--color-white/6%)]',
          side === 'bottom' &&
            'inset-x-0 bottom-0 border-t data-ending-style:translate-y-8 data-starting-style:translate-y-8',
          side === 'top' &&
            'inset-x-0 top-0 border-b data-ending-style:-translate-y-8 data-starting-style:-translate-y-8',
          side === 'left' &&
            'inset-y-0 start-0 w-[calc(100%-(--spacing(12)))] max-w-md border-e data-ending-style:-translate-x-8 data-starting-style:-translate-x-8',
          side === 'right' &&
            'inset-y-0 end-0 w-[calc(100%-(--spacing(12)))] max-w-md border-s data-ending-style:translate-x-8 data-starting-style:translate-x-8',
          variant === 'inset' &&
            'before:hidden sm:rounded-2xl sm:border sm:before:rounded-[calc(var(--radius-2xl)-1px)] sm:**:data-[slot=sheet-footer]:rounded-b-[calc(var(--radius-2xl)-1px)]',
          className
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DrawerClosePrimitive
            aria-label="Close"
            className="absolute end-2 top-2"
            render={<Button size="icon" variant="ghost" />}
            {...closeProps}
          >
            <CloseIcon className="size-5" size={16} />
          </DrawerClosePrimitive>
        )}
      </DrawerContentPrimitive>
    </>
  )
}

export function SheetHeader({
  className,
  render,
  ...props
}: RenderElementProps<'div'>): React.ReactElement {
  return renderElement('div', {
    ...props,
    className: cn(
      'flex flex-col gap-2 p-6 in-[[data-slot=drawer-content]:has([data-slot=sheet-panel])]:pb-3 max-sm:pb-4',
      className
    ),
    'data-slot': 'sheet-header',
    render
  })
}

export function SheetFooter({
  className,
  variant = 'default',
  render,
  ...props
}: RenderElementProps<'div'> & {
  variant?: 'default' | 'bare'
}): React.ReactElement {
  return renderElement('div', {
    ...props,
    className: cn(
      'flex flex-col-reverse gap-2 px-6 sm:flex-row sm:justify-end',
      variant === 'default' && 'border-t bg-muted/72 py-4',
      variant === 'bare' &&
        'in-[[data-slot=drawer-content]:has([data-slot=sheet-panel])]:pt-3 pt-4 pb-6',
      className
    ),
    'data-slot': 'sheet-footer',
    render
  })
}

export function SheetTitle({
  className,
  ...props
}: React.ComponentProps<typeof DrawerTitlePrimitive>): React.ReactElement | null {
  return (
    <DrawerTitlePrimitive
      className={cn('font-bold font-heading text-xl leading-none', className)}
      {...props}
    />
  )
}

export function SheetDescription({
  className,
  ...props
}: React.ComponentProps<typeof DrawerDescriptionPrimitive>): React.ReactElement | null {
  return (
    <DrawerDescriptionPrimitive
      className={cn('text-muted-foreground text-sm', className)}
      {...props}
    />
  )
}

export function SheetPanel({
  className,
  scrollFade = true,
  render,
  ...props
}: RenderElementProps<'div'> & {
  scrollFade?: boolean
}): React.ReactElement {
  return (
    <ScrollArea overscrollContain scrollFade={scrollFade}>
      {renderElement('div', {
        ...props,
        className: cn(
          'p-6 in-[[data-slot=drawer-content]:has([data-slot=sheet-header])]:pt-1 in-[[data-slot=drawer-content]:has([data-slot=sheet-footer]:not(.border-t))]:pb-1',
          className
        ),
        'data-slot': 'sheet-panel',
        render
      })}
    </ScrollArea>
  )
}

export { SheetBackdrop as SheetOverlay, SheetPopup as SheetContent }
