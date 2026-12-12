import { useLayoutEffect, useRef, useState } from 'react'

export function InlineNameInput({
  className = 'workspace-tab-name-input',
  label,
  title,
  onFinish
}: {
  readonly className?: string
  readonly label: string
  readonly title: string
  readonly onFinish: (title: string) => void
}): React.JSX.Element {
  const inputRef = useRef<HTMLInputElement>(null)
  const cancelled = useRef(false)
  const [initialTitle] = useState(title)

  useLayoutEffect(() => {
    const input = inputRef.current
    if (!input) {
      return
    }
    input.focus()
    input.select()

    const doc = input.ownerDocument
    function handleOutsidePointer(event: PointerEvent): void {
      if (event.target !== input) {
        input?.blur()
      }
    }
    doc.addEventListener('pointerdown', handleOutsidePointer, true)
    return () => doc.removeEventListener('pointerdown', handleOutsidePointer, true)
  }, [])

  return (
    <input
      ref={inputRef}
      aria-label={label}
      className={className}
      defaultValue={initialTitle}
      onBlur={({ currentTarget }) => {
        const value = currentTarget.value.trim()
        onFinish(cancelled.current || value === currentTarget.defaultValue ? '' : value)
      }}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.nativeEvent.isComposing || (event.key !== 'Enter' && event.key !== 'Escape')) {
          return
        }
        event.preventDefault()
        cancelled.current = event.key === 'Escape'
        const input = event.currentTarget
        const link = input.parentElement?.querySelector<HTMLElement>('a, button, [role="button"]')
        input.blur()
        requestAnimationFrame(() => link?.focus({ preventScroll: true }))
      }}
    />
  )
}
