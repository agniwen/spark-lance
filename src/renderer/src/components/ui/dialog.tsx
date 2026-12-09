import { CloseIcon } from '@wonder-design/icons-react'
import {
  createDialogController,
  Dialog as DialogRoot,
  DialogBackdrop as DialogBackdropPrimitive,
  DialogClose as DialogClosePrimitive,
  DialogContent as DialogContentPrimitive,
  DialogDescription as DialogDescriptionPrimitive,
  DialogTitle as DialogTitlePrimitive,
  DialogTrigger as DialogTriggerPrimitive
} from '@ui-sdk/react/dialog'
import type React from 'react'
import { Button } from '@renderer/components/ui/button'
import { ScrollArea } from '@renderer/components/ui/scroll-area'
import { renderElement } from '@renderer/lib/render-element'
import type { RenderElementProps } from '@renderer/lib/render-element'
import { cn } from '@renderer/lib/utils'

export const DialogCreateHandle: typeof createDialogController = createDialogController

export const Dialog: typeof DialogRoot = DialogRoot

export function DialogTrigger(
  props: React.ComponentProps<typeof DialogTriggerPrimitive>
): React.ReactElement {
  return <DialogTriggerPrimitive {...props} />
}

export function DialogClose(
  props: React.ComponentProps<typeof DialogClosePrimitive>
): React.ReactElement | null {
  return <DialogClosePrimitive {...props} />
}

export function DialogBackdrop({
  className,
  ...props
}: React.ComponentProps<typeof DialogBackdropPrimitive>): React.ReactElement | null {
  return (
    <DialogBackdropPrimitive
      className={cn(
        'fixed inset-0 z-50 bg-black/32 backdrop-blur-sm transition-all duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0 supports-[-webkit-touch-callout:none]:absolute',
        className
      )}
      {...props}
    />
  )
}

export function DialogPopup({
  className,
  children,
  showCloseButton = true,
  bottomStickOnMobile = true,
  closeProps,
  ...props
}: React.ComponentProps<typeof DialogContentPrimitive> & {
  showCloseButton?: boolean
  bottomStickOnMobile?: boolean
  closeProps?: React.ComponentProps<typeof DialogClosePrimitive>
  children?: React.ReactNode
}): React.ReactElement {
  return (
    <>
      <DialogBackdrop />
      <DialogContentPrimitive
        className={cn(
          'fixed inset-0 z-50 m-auto flex max-h-[calc(100dvh-2rem)] min-h-0 w-[calc(100%-2rem)] max-w-lg origin-center flex-col rounded-2xl border bg-popover not-dark:bg-clip-padding text-popover-foreground shadow-lg/5 outline-none transition-[scale,opacity,translate] duration-200 ease-in-out will-change-transform before:pointer-events-none before:absolute before:inset-0 before:rounded-[calc(var(--radius-2xl)-1px)] before:shadow-[0_1px_--theme(--color-black/4%)] data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-opacity motion-safe:sm:data-ending-style:scale-98 motion-safe:sm:data-starting-style:scale-98 dark:before:shadow-[0_-1px_--theme(--color-white/6%)]',
          bottomStickOnMobile &&
            'max-sm:top-auto max-sm:bottom-0 max-sm:w-full max-sm:max-w-none max-sm:origin-bottom max-sm:rounded-none max-sm:border-x-0 max-sm:border-t max-sm:border-b-0 motion-safe:max-sm:data-ending-style:translate-y-4 motion-safe:max-sm:data-starting-style:translate-y-4 max-sm:before:hidden max-sm:before:rounded-none',
          className
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogClosePrimitive
            aria-label="Close"
            className="absolute end-2 top-2"
            render={<Button size="icon" variant="ghost" />}
            {...closeProps}
          >
            <CloseIcon className="size-5" size={16} />
          </DialogClosePrimitive>
        )}
      </DialogContentPrimitive>
    </>
  )
}

export function DialogHeader({
  className,
  render,
  ...props
}: RenderElementProps<'div'>): React.ReactElement {
  return renderElement('div', {
    ...props,
    className: cn(
      'flex flex-col gap-2 p-6 in-[[data-slot=dialog-content]:has([data-slot=dialog-panel])]:pb-3 max-sm:pb-4',
      className
    ),
    'data-slot': 'dialog-header',
    render
  })
}

export function DialogFooter({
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
      'flex flex-col-reverse gap-2 px-6 sm:flex-row sm:justify-end sm:rounded-b-[calc(var(--radius-2xl)-1px)]',
      variant === 'default' && 'border-t bg-muted/72 py-4',
      variant === 'bare' &&
        'in-[[data-slot=dialog-content]:has([data-slot=dialog-panel])]:pt-3 pt-4 pb-6',
      className
    ),
    'data-slot': 'dialog-footer',
    render
  })
}

export function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogTitlePrimitive>): React.ReactElement | null {
  return (
    <DialogTitlePrimitive
      className={cn('font-bold font-heading text-xl leading-none', className)}
      {...props}
    />
  )
}

export function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogDescriptionPrimitive>): React.ReactElement | null {
  return (
    <DialogDescriptionPrimitive
      className={cn('text-muted-foreground text-sm', className)}
      {...props}
    />
  )
}

export function DialogPanel({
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
          'p-6 in-[[data-slot=dialog-content]:has([data-slot=dialog-header])]:pt-1 in-[[data-slot=dialog-content]:has([data-slot=dialog-footer]:not(.border-t))]:pb-1',
          className
        ),
        'data-slot': 'dialog-panel',
        render
      })}
    </ScrollArea>
  )
}

export { DialogBackdrop as DialogOverlay, DialogPopup as DialogContent }
