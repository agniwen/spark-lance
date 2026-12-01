import { CircleNotchIcon } from '@phosphor-icons/react/dist/csr/CircleNotch'
import type React from 'react'
import { cn } from '@renderer/lib/utils'

export function Spinner({
  className,
  ...props
}: React.ComponentProps<typeof CircleNotchIcon>): React.ReactElement {
  return (
    <CircleNotchIcon
      aria-label="Loading"
      className={cn('animate-spin', className)}
      role="status"
      {...props}
    />
  )
}
