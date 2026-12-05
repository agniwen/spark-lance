import { FieldLegend, FieldSet } from '@ui-sdk/react/field'
import type React from 'react'
import { cn } from '@renderer/lib/utils'

export function Fieldset({
  className,
  ...props
}: React.ComponentProps<typeof FieldSet>): React.ReactElement {
  return <FieldSet className={className} data-slot="fieldset" {...props} />
}

export function FieldsetLegend({
  className,
  ...props
}: React.ComponentProps<typeof FieldLegend>): React.ReactElement | null {
  return (
    <FieldLegend
      className={cn('font-semibold text-foreground', className)}
      data-slot="fieldset-legend"
      {...props}
    />
  )
}
