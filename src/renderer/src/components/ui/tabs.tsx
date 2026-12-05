import {
  Tabs as TabsRoot,
  TabsIndicator,
  TabsList as TabsListPrimitive,
  TabsPanel as TabsPanelPrimitive,
  TabsTab as TabsTabPrimitive
} from '@ui-sdk/react/tabs'
import React from 'react'
import {
  segmentedControlIndicatorSurfaceClassName,
  segmentedControlItemLayoutClassName,
  segmentedControlItemSizeClassNames
} from '@renderer/components/ui/segmented-control'
import type { SegmentedControlSize } from '@renderer/components/ui/segmented-control'
import { cn } from '@renderer/lib/utils'

type TabsVariant = 'default' | 'underline'
type TabsSize = SegmentedControlSize

const TabsListContext: React.Context<TabsSize> = React.createContext<TabsSize>('default')

export function Tabs<A extends string = string>({
  className,
  ...props
}: React.ComponentProps<typeof TabsRoot<A>>): React.ReactElement | null {
  return (
    <TabsRoot
      className={cn('flex flex-col gap-2 data-[orientation=vertical]:flex-row', className)}
      {...props}
    />
  )
}

export function TabsList({
  variant = 'default',
  size = 'default',
  className,
  children,
  ...props
}: React.ComponentProps<typeof TabsListPrimitive> & {
  size?: TabsSize
  variant?: TabsVariant
  children?: React.ReactNode
}): React.ReactElement | null {
  return (
    <TabsListPrimitive
      className={cn(
        'relative z-0 flex w-fit items-center justify-center gap-x-0.5 text-muted-foreground',
        'data-[orientation=vertical]:flex-col',
        variant === 'default'
          ? 'rounded-lg bg-muted p-0.5 text-muted-foreground/72'
          : 'data-[orientation=vertical]:px-1 data-[orientation=horizontal]:py-1 *:data-[slot=tabs-tab]:hover:bg-accent',
        className
      )}
      data-size={size}
      {...props}
    >
      <TabsListContext.Provider value={size}>{children}</TabsListContext.Provider>
      <TabsIndicator
        className={cn(
          'absolute bottom-0 left-0 h-(--active-tab-height) w-(--active-tab-width) translate-x-(--active-tab-left) -translate-y-(--active-tab-bottom) transition-[width,translate] duration-200 ease-in-out motion-reduce:transition-none',
          variant === 'underline'
            ? 'z-10 bg-primary data-[orientation=horizontal]:h-0.5 data-[orientation=vertical]:w-0.5 data-[orientation=vertical]:-translate-x-px data-[orientation=horizontal]:translate-y-px'
            : cn('-z-1', segmentedControlIndicatorSurfaceClassName)
        )}
      />
    </TabsListPrimitive>
  )
}

export function TabsTab({
  className,
  size,
  ...props
}: React.ComponentProps<typeof TabsTabPrimitive> & {
  size?: TabsSize
}): React.ReactElement | null {
  const contextSize = React.useContext(TabsListContext)
  const resolvedSize = size ?? contextSize

  return (
    <TabsTabPrimitive
      className={cn(
        'relative flex shrink-0 grow cursor-default items-center justify-center whitespace-nowrap rounded-md border border-transparent font-medium outline-none transition-[color,background-color,box-shadow] hover:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring data-disabled:pointer-events-none data-[orientation=vertical]:w-full data-[orientation=vertical]:justify-start data-selected:text-foreground data-disabled:opacity-64 text-sm',
        segmentedControlItemLayoutClassName,
        segmentedControlItemSizeClassNames[resolvedSize],
        className
      )}
      data-size={resolvedSize}
      {...props}
    />
  )
}

export function TabsPanel({
  className,
  ...props
}: React.ComponentProps<typeof TabsPanelPrimitive>): React.ReactElement | null {
  return <TabsPanelPrimitive className={cn('flex-1 outline-none', className)} {...props} />
}

export const TabsPrimitive = {
  Root: TabsRoot,
  List: TabsListPrimitive,
  Tab: TabsTabPrimitive,
  Indicator: TabsIndicator,
  Panel: TabsPanelPrimitive
}

export { TabsTab as TabsTrigger, TabsPanel as TabsContent, type TabsSize, type TabsVariant }
