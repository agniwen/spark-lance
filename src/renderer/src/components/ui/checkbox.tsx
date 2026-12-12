import { CheckIcon, MinusIcon } from '@renderer/components/icons'
import { Checkbox as CheckboxRoot, CheckboxIndicator } from '@ui-sdk/react/checkbox'
import type React from 'react'
import { cn } from '@renderer/lib/utils'

export function Checkbox({
  className,
  ...props
}: React.ComponentProps<typeof CheckboxRoot>): React.ReactElement {
  return (
    <CheckboxRoot
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center rounded-[.25rem] border border-input bg-background not-dark:bg-clip-padding shadow-xs/5 outline-none ring-ring transition-shadow before:pointer-events-none before:absolute before:inset-0 before:rounded-[3px] not-data-disabled:not-data-checked:not-aria-invalid:before:shadow-[0_1px_--theme(--color-black/4%)] focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-offset-background aria-invalid:border-destructive/36 focus-visible:aria-invalid:border-destructive/64 focus-visible:aria-invalid:ring-destructive/48 data-disabled:cursor-not-allowed data-disabled:opacity-64 size-4 dark:not-data-checked:bg-input/32 dark:aria-invalid:ring-destructive/24 dark:not-data-disabled:not-data-checked:not-aria-invalid:before:shadow-[0_-1px_--theme(--color-white/6%)] [[data-disabled],[data-checked],[aria-invalid]]:shadow-none',
        className
      )}
      {...props}
    >
      <CheckboxIndicator
        className="absolute -inset-px flex items-center justify-center rounded-[.25rem] text-primary-foreground data-unchecked:hidden data-checked:bg-primary data-indeterminate:text-foreground"
        keepMounted
      >
        {(state) =>
          state.indeterminate ? <MinusIcon className="size-3" /> : <CheckIcon className="size-3" />
        }
      </CheckboxIndicator>
    </CheckboxRoot>
  )
}
