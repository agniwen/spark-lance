import {
  Progress as ProgressRoot,
  ProgressIndicator as ProgressIndicatorPrimitive,
  ProgressLabel as ProgressLabelPrimitive,
  ProgressTrack as ProgressTrackPrimitive,
  ProgressValue as ProgressValuePrimitive
} from '@ui-sdk/react/progress'
import type React from 'react'
import { cn } from '@renderer/lib/utils'

export function Progress({
  className,
  children,
  ...props
}: React.ComponentProps<typeof ProgressRoot>): React.ReactElement | null {
  return (
    <ProgressRoot className={cn('flex w-full flex-col gap-2', className)} {...props}>
      {children ? (
        children
      ) : (
        <ProgressTrack>
          <ProgressIndicator />
        </ProgressTrack>
      )}
    </ProgressRoot>
  )
}

export function ProgressLabel({
  className,
  ...props
}: React.ComponentProps<typeof ProgressLabelPrimitive>): React.ReactElement | null {
  return <ProgressLabelPrimitive className={cn('font-medium text-sm', className)} {...props} />
}

export function ProgressTrack({
  className,
  ...props
}: React.ComponentProps<typeof ProgressTrackPrimitive>): React.ReactElement | null {
  return (
    <ProgressTrackPrimitive
      className={cn('block h-1.5 w-full overflow-hidden rounded-full bg-input', className)}
      {...props}
    />
  )
}

export function ProgressIndicator({
  className,
  ...props
}: React.ComponentProps<typeof ProgressIndicatorPrimitive>): React.ReactElement | null {
  return (
    <ProgressIndicatorPrimitive
      className={cn('bg-primary transition-all duration-500', className)}
      {...props}
    />
  )
}

export function ProgressValue({
  className,
  ...props
}: React.ComponentProps<typeof ProgressValuePrimitive>): React.ReactElement {
  return <ProgressValuePrimitive className={cn('text-sm tabular-nums', className)} {...props} />
}
