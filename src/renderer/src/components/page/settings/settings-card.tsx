import { Card } from '@renderer/components/ui/card'
import { Field, FieldDescription, FieldLabel } from '@renderer/components/ui/field'
import { cn } from '@renderer/lib/utils'
import type { ReactNode } from 'react'

interface SettingsGroupProps {
  title?: string
  children: ReactNode
  className?: string
}

export function SettingsGroup({
  title,
  children,
  className
}: SettingsGroupProps): React.JSX.Element {
  return (
    <div className={cn('grid gap-2', className)}>
      {title ? <h2 className="px-1 font-medium text-muted-foreground text-xs">{title}</h2> : null}
      <Card className="divide-y divide-border overflow-hidden rounded-xl shadow-none before:hidden">
        {children}
      </Card>
    </div>
  )
}

interface SettingsItemProps {
  label: string
  description?: string
  children: ReactNode
  clickable?: boolean
  className?: string
}

export function SettingsItem({
  label,
  description,
  children,
  clickable = false,
  className
}: SettingsItemProps): React.JSX.Element {
  if (clickable) {
    return (
      <Field className={cn('gap-0', className)}>
        <FieldLabel className="flex w-full cursor-pointer items-center justify-between gap-6 px-4 py-3.5 font-normal transition-colors hover:bg-accent/50">
          <span className="grid min-w-0 flex-1 gap-0.5">
            <span className="font-medium text-foreground text-sm">{label}</span>
            {description ? <FieldDescription>{description}</FieldDescription> : null}
          </span>
          <span className="shrink-0">{children}</span>
        </FieldLabel>
      </Field>
    )
  }

  return (
    <Field className={cn('flex-row items-center justify-between gap-6 px-4 py-3.5', className)}>
      <div className="grid min-w-0 flex-1 gap-0.5">
        <FieldLabel>{label}</FieldLabel>
        {description ? <FieldDescription>{description}</FieldDescription> : null}
      </div>
      <div className="shrink-0">{children}</div>
    </Field>
  )
}
