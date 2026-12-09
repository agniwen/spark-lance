import { LoaderIcon } from '@wonder-design/icons-react'
import type React from 'react'
import { cn } from '@renderer/lib/utils'

export function Spinner({
  className,
  size = 16,
  ...props
}: React.ComponentProps<typeof LoaderIcon>): React.ReactElement {
  return (
    <LoaderIcon
      aria-label="Loading"
      className={cn('size-5 animate-spin', className)}
      role="status"
      size={size}
      {...props}
    />
  )
}
