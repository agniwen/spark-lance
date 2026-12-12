import { useCallback, useReducer } from 'react'

type DialogState<T> = { open: boolean; target: T } | null
type DialogAction<T> = { type: 'show'; target: T } | { type: 'close' } | { type: 'closed' }

export function dialogReducer<T>(state: DialogState<T>, action: DialogAction<T>): DialogState<T> {
  switch (action.type) {
    case 'show':
      return { open: true, target: action.target }
    case 'close':
      return state?.open ? { ...state, open: false } : state
    case 'closed':
      return state?.open ? state : null
  }
}

interface DialogControls<T> {
  readonly open: boolean
  readonly target: T | null
  readonly show: (target: T) => void
  readonly close: () => void
  readonly onOpenChangeComplete: (open: boolean) => void
}

export function useDialogState<T>(): DialogControls<T> {
  const [state, dispatch] = useReducer(dialogReducer<T>, null)
  const show = useCallback((target: T) => dispatch({ type: 'show', target }), [])
  const close = useCallback(() => dispatch({ type: 'close' }), [])
  const onOpenChangeComplete = useCallback((open: boolean) => {
    if (!open) {
      dispatch({ type: 'closed' })
    }
  }, [])

  return {
    open: state?.open ?? false,
    target: state?.target ?? null,
    show,
    close,
    onOpenChangeComplete
  }
}
