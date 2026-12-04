import { cn } from '@renderer/lib/utils'
import type { HTMLAttributes } from 'react'

export interface PaneDividerProps {
  readonly orientation: 'vertical' | 'horizontal'
  readonly variant?: 'inline' | 'overlay'
  readonly label: string
  readonly controls: string
  readonly size: number
  readonly minSize: number
  readonly maxSize: number
  readonly hidden?: boolean
  readonly className?: string
  readonly resizeHandle: HTMLAttributes<HTMLDivElement>
}

export function PaneDivider({
  orientation,
  variant = 'inline',
  label,
  controls,
  size,
  minSize,
  maxSize,
  hidden = false,
  className,
  resizeHandle
}: PaneDividerProps): React.JSX.Element {
  return (
    <div
      className={cn('pane-divider', className)}
      data-orientation={orientation}
      data-variant={variant}
      role="separator"
      aria-label={label}
      aria-controls={controls}
      aria-orientation={orientation}
      aria-valuemin={minSize}
      aria-valuemax={maxSize}
      aria-valuenow={size}
      hidden={hidden}
      tabIndex={0}
      {...resizeHandle}
    />
  )
}
