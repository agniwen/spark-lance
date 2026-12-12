import {
  ScrollArea as ScrollAreaRoot,
  ScrollAreaContent,
  ScrollAreaCorner,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport
} from '@ui-sdk/react/scroll-area'
import type React from 'react'
import { cn } from '@renderer/lib/utils'

export function ScrollArea({
  className,
  children,
  viewportRef,
  scrollFade = false,
  scrollbarGutter = false,
  fill = false,
  clampContentMinWidth = true,
  overscrollContain = false,
  ...props
}: React.ComponentProps<typeof ScrollAreaRoot> & {
  viewportRef?: React.Ref<HTMLDivElement>
  scrollFade?: boolean
  scrollbarGutter?: boolean
  fill?: boolean
  clampContentMinWidth?: boolean
  overscrollContain?: boolean
}): React.ReactElement {
  return (
    <ScrollAreaRoot className={cn('size-full min-h-0', className)} {...props}>
      <ScrollAreaViewport
        ref={viewportRef}
        className={cn(
          'size-full rounded-[inherit] outline-none transition-shadow focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background',
          overscrollContain &&
            'data-overflow-y:overscroll-y-contain data-overflow-x:overscroll-x-contain',
          scrollFade &&
            '[--scroll-area-overflow-y-start:inherit] [--scroll-area-overflow-y-end:inherit] [--scroll-area-overflow-x-start:inherit] [--scroll-area-overflow-x-end:inherit] mask-t-from-[calc(100%-min(var(--fade-size),var(--scroll-area-overflow-y-start)))] mask-b-from-[calc(100%-min(var(--fade-size),var(--scroll-area-overflow-y-end)))] mask-l-from-[calc(100%-min(var(--fade-size),var(--scroll-area-overflow-x-start)))] mask-r-from-[calc(100%-min(var(--fade-size),var(--scroll-area-overflow-x-end)))] [--fade-size:1.5rem]',
          scrollbarGutter && 'data-overflow-y:pe-2.5 data-overflow-x:pb-2.5'
        )}
      >
        <ScrollAreaContent
          className={cn(fill && 'size-full')}
          style={clampContentMinWidth ? { minWidth: 0 } : undefined}
        >
          {children}
        </ScrollAreaContent>
      </ScrollAreaViewport>
      <ScrollBar orientation="vertical" />
      <ScrollBar orientation="horizontal" />
      <ScrollAreaCorner />
    </ScrollAreaRoot>
  )
}

export function ScrollBar({
  className,
  orientation = 'vertical',
  ...props
}: React.ComponentProps<typeof ScrollAreaScrollbar>): React.ReactElement {
  return (
    <ScrollAreaScrollbar
      className={cn(
        'm-1 flex opacity-0 transition-opacity delay-300 data-[orientation=horizontal]:h-1.5 data-[orientation=vertical]:w-1.5 data-[orientation=horizontal]:flex-col data-visible:opacity-100 data-hovering:opacity-100 data-scrolling:opacity-100 data-visible:delay-0 data-hovering:delay-0 data-scrolling:delay-0 data-visible:duration-100 data-hovering:duration-100 data-scrolling:duration-100',
        className
      )}
      orientation={orientation}
      {...props}
    >
      <ScrollAreaThumb className="relative flex-1 rounded-full bg-foreground/20" />
    </ScrollAreaScrollbar>
  )
}
