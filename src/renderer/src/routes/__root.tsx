import { useThemeSync } from '@renderer/hooks/use-theme-sync'
import { Outlet, createRootRoute } from '@tanstack/react-router'

function RootLayout(): React.JSX.Element {
  useThemeSync()

  return <Outlet />
}

export const Route = createRootRoute({ component: RootLayout })
