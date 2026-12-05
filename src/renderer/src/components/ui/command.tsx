import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/csr/MagnifyingGlass'
import {
  Command as CommandRoot,
  CommandEmpty as CommandEmptyPrimitive,
  CommandGroup as CommandGroupPrimitive,
  CommandGroupLabel as CommandGroupLabelPrimitive,
  CommandInput as CommandInputPrimitive,
  CommandItem as CommandItemPrimitive,
  CommandList as CommandListPrimitive,
  CommandSeparator as CommandSeparatorPrimitive,
  CommandShortcut as CommandShortcutPrimitive
} from '@ui-sdk/react/command'
import {
  createDialogController,
  Dialog as CommandDialogRoot,
  DialogBackdrop as CommandDialogBackdropPrimitive,
  DialogContent as CommandDialogContentPrimitive,
  DialogTrigger as CommandDialogTriggerPrimitive
} from '@ui-sdk/react/dialog'
import type React from 'react'
import { ScrollArea } from '@renderer/components/ui/scroll-area'
import { cn } from '@renderer/lib/utils'

export const CommandDialog: typeof CommandDialogRoot = CommandDialogRoot

export const CommandCreateHandle: typeof createDialogController = createDialogController

export function CommandDialogTrigger(
  props: React.ComponentProps<typeof CommandDialogTriggerPrimitive>
): React.ReactElement {
  return <CommandDialogTriggerPrimitive {...props} />
}

export function CommandDialogBackdrop({
  className,
  ...props
}: React.ComponentProps<typeof CommandDialogBackdropPrimitive>): React.ReactElement | null {
  return (
    <CommandDialogBackdropPrimitive
      className={cn(
        'fixed inset-0 z-50 bg-black/32 backdrop-blur-sm transition-all duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0 supports-[-webkit-touch-callout:none]:absolute',
        className
      )}
      {...props}
    />
  )
}

export function CommandDialogPopup({
  className,
  children,
  ...props
}: React.ComponentProps<typeof CommandDialogContentPrimitive>): React.ReactElement {
  return (
    <>
      <CommandDialogBackdrop />
      <CommandDialogContentPrimitive
        className={cn(
          'fixed inset-x-0 top-[max(--spacing(4),4vh)] z-50 mx-auto flex max-h-105 min-h-0 w-[calc(100%-2rem)] max-w-xl flex-col rounded-2xl border bg-popover not-dark:bg-clip-padding text-popover-foreground shadow-lg/5 outline-none transition-[scale,opacity,translate] duration-200 ease-in-out will-change-transform before:pointer-events-none before:absolute before:inset-0 before:rounded-[calc(var(--radius-2xl)-1px)] before:bg-muted/72 before:shadow-[0_1px_--theme(--color-black/4%)] data-ending-style:scale-98 data-starting-style:scale-98 data-ending-style:opacity-0 data-starting-style:opacity-0 sm:top-[10vh] dark:before:shadow-[0_-1px_--theme(--color-white/6%)]',
          className
        )}
        {...props}
      >
        {children}
      </CommandDialogContentPrimitive>
    </>
  )
}

export function Command({
  autoHighlight = true,
  ...props
}: React.ComponentProps<typeof CommandRoot>): React.ReactElement | null {
  return <CommandRoot autoHighlight={autoHighlight} {...props} />
}

export function CommandInput({
  className,
  ...props
}: React.ComponentProps<typeof CommandInputPrimitive>): React.ReactElement | null {
  return (
    <div className="flex items-center gap-2 px-3.5 py-2.5">
      <MagnifyingGlassIcon className="size-4 shrink-0 opacity-70" />
      <CommandInputPrimitive
        autoFocus
        className={cn(
          'w-full bg-transparent text-foreground text-sm outline-none placeholder:text-muted-foreground/72',
          className
        )}
        {...props}
      />
    </div>
  )
}

export function CommandList({
  className,
  ...props
}: React.ComponentProps<typeof CommandListPrimitive>): React.ReactElement {
  return (
    <ScrollArea overscrollContain scrollbarGutter scrollFade>
      <CommandListPrimitive
        className={cn('not-empty:scroll-py-2 not-empty:p-2 in-data-overflow-y:pe-3', className)}
        {...props}
      />
    </ScrollArea>
  )
}

export function CommandEmpty({
  className,
  ...props
}: React.ComponentProps<typeof CommandEmptyPrimitive>): React.ReactElement | null {
  return (
    <CommandEmptyPrimitive
      className={cn('not-empty:py-6 text-center text-muted-foreground text-sm', className)}
      {...props}
    />
  )
}

export function CommandPanel({
  className,
  ...props
}: React.ComponentProps<'div'>): React.ReactElement {
  return (
    <div
      className={cn(
        'relative -mx-px not-has-[+[data-slot=command-footer]]:-mb-px min-h-0 rounded-t-xl not-has-[+[data-slot=command-footer]]:rounded-b-2xl border border-b-0 bg-popover bg-clip-padding shadow-xs/5 [clip-path:inset(0_1px)] not-has-[+[data-slot=command-footer]]:[clip-path:inset(0_1px_1px_1px_round_0_0_calc(var(--radius-2xl)-1px)_calc(var(--radius-2xl)-1px))] before:pointer-events-none before:absolute before:inset-0 before:rounded-t-[calc(var(--radius-xl)-1px)] **:data-[slot=scroll-area-scrollbar]:mt-2',
        className
      )}
      {...props}
    />
  )
}

export function CommandGroup({
  className,
  ...props
}: React.ComponentProps<typeof CommandGroupPrimitive>): React.ReactElement | null {
  return <CommandGroupPrimitive className={cn('[[role=group]+&]:mt-1.5', className)} {...props} />
}

export function CommandGroupLabel({
  className,
  ...props
}: React.ComponentProps<typeof CommandGroupLabelPrimitive>): React.ReactElement | null {
  return (
    <CommandGroupLabelPrimitive
      className={cn('px-2 py-1.5 font-medium text-muted-foreground text-xs', className)}
      {...props}
    />
  )
}

export function CommandItem({
  className,
  ...props
}: React.ComponentProps<typeof CommandItemPrimitive>): React.ReactElement | null {
  return (
    <CommandItemPrimitive
      className={cn(
        'flex cursor-default select-none items-center rounded-sm px-2 py-1.5 outline-none data-disabled:pointer-events-none data-highlighted:bg-accent data-highlighted:text-accent-foreground data-disabled:opacity-64 min-h-7 text-sm',
        className
      )}
      {...props}
    />
  )
}

export function CommandSeparator({
  className,
  ...props
}: React.ComponentProps<typeof CommandSeparatorPrimitive>): React.ReactElement | null {
  return (
    <CommandSeparatorPrimitive
      className={cn('mx-2 my-2 h-px bg-border last:hidden', className)}
      {...props}
    />
  )
}

export function CommandShortcut({
  className,
  ...props
}: React.ComponentProps<typeof CommandShortcutPrimitive>): React.ReactElement | null {
  return (
    <CommandShortcutPrimitive
      className={cn(
        'ms-auto font-medium font-sans text-muted-foreground/72 text-xs tracking-widest',
        className
      )}
      {...props}
    />
  )
}

export function CommandFooter({
  className,
  ...props
}: React.ComponentProps<'div'>): React.ReactElement {
  return (
    <div
      className={cn(
        'flex items-center justify-between gap-2 rounded-b-[calc(var(--radius-2xl)-1px)] border-t px-5 py-3 text-muted-foreground text-xs',
        className
      )}
      data-slot="command-footer"
      {...props}
    />
  )
}
