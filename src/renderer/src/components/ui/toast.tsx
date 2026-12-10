import {
  CircleCheckFilledIcon,
  CircleCrossIcon,
  InfoCircleIcon,
  LoaderIcon,
  WarningIcon
} from '@wonder-design/icons-react'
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
  error: CircleCrossIcon,
  info: InfoCircleIcon,
  loading: LoaderIcon,
  success: CircleCheckFilledIcon,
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
          'fixed z-60 w-[calc(100%-var(--toast-inset)*2)] max-w-90 [--toast-inset:--spacing(4)] sm:[--toast-inset:--spacing(8)]',
          '[&>[data-slot=toast-list]]:grid [&>[data-slot=toast-list]]:gap-2',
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
              <div className="flex min-w-0 gap-2">
                {Icon && (
                  <div
                    className="[&>svg]:h-lh [&>svg]:w-5 [&_svg]:pointer-events-none [&_svg]:shrink-0"
                    data-slot="toast-icon"
                  >
                    <Icon
                      className="in-data-[type=loading]:animate-spin in-data-[type=error]:text-destructive in-data-[type=info]:text-info in-data-[type=success]:text-success in-data-[type=warning]:text-warning in-data-[type=loading]:opacity-80"
                      size={16}
                    />
                  </div>
                )}
                <div className="flex min-w-0 flex-col gap-0.5">
                  <ToastTitle className="font-medium" />
                  <ToastDescription className="wrap-anywhere text-muted-foreground" />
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
