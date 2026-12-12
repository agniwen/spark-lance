import { LoaderIcon } from '@renderer/components/icons'
import type React from 'react'
import { cn } from '@renderer/lib/utils'

export function Spinner({
  className,
  ...props
}: React.ComponentProps<typeof LoaderIcon>): React.ReactElement {
  return (
    <LoaderIcon
      aria-hidden={false}
      aria-label="Loading"
      className={cn('animate-spin', className)}
      role="status"
      {...props}
    />
  )
}
