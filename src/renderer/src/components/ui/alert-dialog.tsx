import {
  AlertDialog as AlertDialogRoot,
  AlertDialogBackdrop as AlertDialogBackdropPrimitive,
  AlertDialogClose as AlertDialogClosePrimitive,
  AlertDialogContent as AlertDialogContentPrimitive,
  AlertDialogDescription as AlertDialogDescriptionPrimitive,
  AlertDialogTitle as AlertDialogTitlePrimitive,
  AlertDialogTrigger as AlertDialogTriggerPrimitive,
  createAlertDialogController
} from '@ui-sdk/react/alert-dialog'
import type React from 'react'
import { cn } from '@renderer/lib/utils'

export const AlertDialogCreateHandle: typeof createAlertDialogController =
  createAlertDialogController

export const AlertDialog: typeof AlertDialogRoot = AlertDialogRoot

export function AlertDialogTrigger(
  props: React.ComponentProps<typeof AlertDialogTriggerPrimitive>
): React.ReactElement {
  return <AlertDialogTriggerPrimitive {...props} />
}

export function AlertDialogBackdrop({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogBackdropPrimitive>): React.ReactElement | null {
  return (
    <AlertDialogBackdropPrimitive
      className={cn(
        'fixed inset-0 z-50 bg-background/70 backdrop-blur-sm transition-all duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0 supports-[-webkit-touch-callout:none]:absolute dark:bg-black/32',
        className
      )}
      {...props}
    />
  )
}

export function AlertDialogPopup({
  className,
  bottomStickOnMobile = true,
  ...props
}: React.ComponentProps<typeof AlertDialogContentPrimitive> & {
  bottomStickOnMobile?: boolean
}): React.ReactElement {
  return (
    <>
      <AlertDialogBackdrop />
      <AlertDialogContentPrimitive
        className={cn(
          'fixed inset-0 z-50 m-auto flex max-h-[calc(100dvh-2rem)] min-h-0 w-[calc(100%-2rem)] max-w-lg origin-center flex-col rounded-2xl border bg-popover not-dark:bg-clip-padding text-popover-foreground shadow-lg/5 transition-[scale,opacity,translate] duration-200 ease-in-out will-change-transform before:pointer-events-none before:absolute before:inset-0 before:rounded-[calc(var(--radius-2xl)-1px)] before:shadow-[0_1px_--theme(--color-black/4%)] data-ending-style:opacity-0 data-starting-style:opacity-0 sm:data-ending-style:scale-98 sm:data-starting-style:scale-98 dark:before:shadow-[0_-1px_--theme(--color-white/6%)]',
          bottomStickOnMobile &&
            'max-sm:top-auto max-sm:bottom-0 max-sm:w-full max-sm:max-w-none max-sm:origin-bottom max-sm:rounded-none max-sm:border-x-0 max-sm:border-t max-sm:border-b-0 max-sm:data-ending-style:translate-y-4 max-sm:data-starting-style:translate-y-4 max-sm:before:hidden max-sm:before:rounded-none',
          className
        )}
        {...props}
      />
    </>
  )
}

export function AlertDialogHeader({
  className,
  ...props
}: React.ComponentProps<'div'>): React.ReactElement {
  return (
    <div
      className={cn('flex flex-col gap-2 p-6 text-center max-sm:pb-4 sm:text-left', className)}
      data-slot="alert-dialog-header"
      {...props}
    />
  )
}

export function AlertDialogFooter({
  className,
  variant = 'default',
  ...props
}: React.ComponentProps<'div'> & {
  variant?: 'default' | 'bare'
}): React.ReactElement {
  return (
    <div
      className={cn(
        'flex flex-col-reverse gap-2 px-6 sm:flex-row sm:justify-end sm:rounded-b-[calc(var(--radius-2xl)-1px)]',
        variant === 'default' && 'border-t bg-muted/72 py-4',
        variant === 'bare' && 'pb-6',
        className
      )}
      data-slot="alert-dialog-footer"
      {...props}
    />
  )
}

export function AlertDialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogTitlePrimitive>): React.ReactElement | null {
  return (
    <AlertDialogTitlePrimitive
      className={cn('font-bold font-heading text-xl leading-none', className)}
      {...props}
    />
  )
}

export function AlertDialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogDescriptionPrimitive>): React.ReactElement | null {
  return (
    <AlertDialogDescriptionPrimitive
      className={cn('text-muted-foreground text-sm', className)}
      {...props}
    />
  )
}

export function AlertDialogClose(
  props: React.ComponentProps<typeof AlertDialogClosePrimitive>
): React.ReactElement | null {
  return <AlertDialogClosePrimitive {...props} />
}

export { AlertDialogBackdrop as AlertDialogOverlay, AlertDialogPopup as AlertDialogContent }
