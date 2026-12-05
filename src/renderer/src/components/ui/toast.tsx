import { CheckCircleIcon } from '@phosphor-icons/react/dist/csr/CheckCircle'
import { CircleNotchIcon } from '@phosphor-icons/react/dist/csr/CircleNotch'
import { InfoIcon } from '@phosphor-icons/react/dist/csr/Info'
import { WarningCircleIcon } from '@phosphor-icons/react/dist/csr/WarningCircle'
import { WarningIcon } from '@phosphor-icons/react/dist/csr/Warning'
import {
  createToaster,
  Toast,
  ToastAction,
  ToastDescription,
  ToastRegion,
  ToastTitle
} from '@ui-sdk/react/toast'
import type React from 'react'
import { buttonVariants } from '@renderer/components/ui/button'
import { cn } from '@renderer/lib/utils'

const TOAST_ICONS = {
  error: WarningCircleIcon,
  info: InfoIcon,
  loading: CircleNotchIcon,
  success: CheckCircleIcon,
  warning: WarningIcon
} as const

type ToastIconType = keyof typeof TOAST_ICONS

function isToastType(type: string): type is ToastIconType {
  return (
    type === 'error' ||
    type === 'info' ||
    type === 'loading' ||
    type === 'success' ||
    type === 'warning'
  )
}

function toastIcon(type: string | undefined): (typeof TOAST_ICONS)[ToastIconType] | null {
  if (type !== undefined && isToastType(type)) {
    return TOAST_ICONS[type]
  }
  return null
}

export type ToastPosition =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right'

export const toastManager: ReturnType<typeof createToaster<React.ReactNode>> = createToaster()

export interface ToastProviderProps {
  children?: React.ReactNode
  position?: ToastPosition
}

const POSITION_MAP: Record<
  ToastPosition,
  { side: 'top' | 'bottom'; align: 'start' | 'center' | 'end' }
> = {
  'top-left': { side: 'top', align: 'start' },
  'top-center': { side: 'top', align: 'center' },
  'top-right': { side: 'top', align: 'end' },
  'bottom-left': { side: 'bottom', align: 'start' },
  'bottom-center': { side: 'bottom', align: 'center' },
  'bottom-right': { side: 'bottom', align: 'end' }
}

export function ToastProvider({
  children,
  position = 'bottom-right'
}: ToastProviderProps): React.ReactElement {
  const { side, align } = POSITION_MAP[position]

  return (
    <>
      {children}
      <ToastRegion
        align={align}
        className={cn(
          'fixed z-60 flex w-[calc(100%-var(--toast-inset)*2)] max-w-90 flex-col gap-2 [--toast-inset:--spacing(4)] sm:[--toast-inset:--spacing(8)]',
          'data-[side=top]:top-(--toast-inset) data-[side=bottom]:bottom-(--toast-inset)',
          'data-[align=start]:left-(--toast-inset) data-[align=end]:right-(--toast-inset) data-[align=center]:left-1/2 data-[align=center]:-translate-x-1/2'
        )}
        side={side}
        toaster={toastManager}
      >
        {(item) => {
          const Icon = toastIcon(item.type)
          return (
            <Toast
              className="pointer-events-auto flex items-center justify-between gap-1.5 overflow-hidden rounded-lg border bg-popover not-dark:bg-clip-padding px-3.5 py-3 text-popover-foreground text-sm shadow-lg/5 transition-[transform,opacity] duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0"
              key={item.id}
            >
              <div className="flex gap-2">
                {Icon && (
                  <div
                    className="[&>svg]:h-lh [&>svg]:w-4 [&_svg]:pointer-events-none [&_svg]:shrink-0"
                    data-slot="toast-icon"
                  >
                    <Icon className="in-data-[type=loading]:animate-spin in-data-[type=error]:text-destructive in-data-[type=info]:text-info in-data-[type=success]:text-success in-data-[type=warning]:text-warning in-data-[type=loading]:opacity-80" />
                  </div>
                )}
                <div className="flex flex-col gap-0.5">
                  <ToastTitle className="font-medium" />
                  <ToastDescription className="text-muted-foreground" />
                </div>
              </div>
              {item.action && <ToastAction className={buttonVariants({ size: 'xs' })} />}
            </Toast>
          )
        }}
      </ToastRegion>
    </>
  )
}
