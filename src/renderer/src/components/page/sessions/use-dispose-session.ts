import { disposeAgentStream } from '@renderer/lib/agent-stream'
import { client } from '@renderer/lib/orpc'
import {
  clearSessionUiStateAtom,
  terminalPaneStatesAtom
} from '@renderer/state/workspace/session-ui-store'
import { useStore } from 'jotai'
import { useCallback } from 'react'
import { panelStreamId, PRIMARY_PANEL_ID } from './session-layout-codec'

export function useDisposeSession(): (sessionId: string) => void {
  const store = useStore()
  return useCallback(
    (sessionId: string) => {
      disposeAgentStream(panelStreamId(sessionId, PRIMARY_PANEL_ID))
      const paneState = store.get(terminalPaneStatesAtom)[sessionId]
      const tabIds = paneState ? paneState.tabs.map((tab) => tab.id) : ['term-1']
      for (const tabId of tabIds) {
        void client.terminal.kill({ id: `${sessionId}:${tabId}` })
      }
      store.set(clearSessionUiStateAtom, sessionId)
    },
    [store]
  )
}
