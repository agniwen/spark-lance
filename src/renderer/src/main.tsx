import './assets/main.css'

import { ToastProvider } from '@renderer/components/ui/toast'
import { TooltipProvider } from '@renderer/components/ui/tooltip'
import { reconnectQueues } from '@renderer/lib/agent-stream'
import { initializeSettings, workspaceStore } from '@renderer/state/workspace/settings-atoms'
import { applyTheme } from '@renderer/hooks/use-theme-sync'
import { HotkeysProvider } from '@tanstack/react-hotkeys'
import { createHashHistory, createRouter, RouterProvider } from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Provider } from 'jotai'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { routeTree } from './route-tree.gen'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1
    }
  }
})

const router = createRouter({ routeTree, history: createHashHistory() })

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}

applyTheme(await initializeSettings(queryClient))
reconnectQueues()

const rootElement = document.getElementById('root')
if (!rootElement) {
  throw new Error('Root element #root was not found')
}

createRoot(rootElement).render(
  <StrictMode>
    <Provider store={workspaceStore}>
      <QueryClientProvider client={queryClient}>
        <HotkeysProvider>
          <TooltipProvider delay={300}>
            <ToastProvider>
              <RouterProvider router={router} />
            </ToastProvider>
          </TooltipProvider>
        </HotkeysProvider>
      </QueryClientProvider>
    </Provider>
  </StrictMode>
)
