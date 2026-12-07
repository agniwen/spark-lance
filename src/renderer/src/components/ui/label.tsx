import { Label as LabelPrimitive } from '@ui-sdk/react/label'
import type React from 'react'
import { cn } from '@renderer/lib/utils'

export function Label({
  className,
  ...props
}: React.ComponentProps<typeof LabelPrimitive>): React.ReactElement | null {
  return (
    <LabelPrimitive
      className={cn(
        'inline-flex items-center gap-2 font-medium text-foreground text-sm/4',
        className
      )}
      {...props}
    />
  )
}
