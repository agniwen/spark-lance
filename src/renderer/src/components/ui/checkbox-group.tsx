import { CheckboxGroup as CheckboxGroupRoot } from '@ui-sdk/react/checkbox'
import type React from 'react'
import { cn } from '@renderer/lib/utils'

export function CheckboxGroup<T extends string = string>({
  className,
  ...props
}: React.ComponentProps<typeof CheckboxGroupRoot<T>>): React.ReactElement {
  return (
    <CheckboxGroupRoot className={cn('flex flex-col items-start gap-3', className)} {...props} />
  )
}
