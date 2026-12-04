import { Button } from '@renderer/components/ui/button'
import { Kbd, KbdGroup } from '@renderer/components/ui/kbd'
import { Tooltip, TooltipPopup, TooltipTrigger } from '@renderer/components/ui/tooltip'
import { useFormatForDisplay } from '@tanstack/react-hotkeys'
import type { RegisterableHotkey } from '@tanstack/react-hotkeys'
import { memo } from 'react'
import type { ReactNode } from 'react'

export interface WorkspaceTitlebarButtonProps {
  readonly label: string
  readonly hotkey: RegisterableHotkey
  readonly icon: ReactNode
  readonly active?: boolean
  readonly controls?: string
  readonly expanded?: boolean
  readonly pressed?: boolean
  readonly onClick: () => void
}

export const WorkspaceTitlebarButton = memo(function WorkspaceTitlebarButton({
  label,
  hotkey,
  icon,
  active = false,
  controls,
  expanded,
  pressed,
  onClick
}: WorkspaceTitlebarButtonProps): React.JSX.Element {
  const formatForDisplay = useFormatForDisplay()
  const formatted = formatForDisplay(hotkey, { parts: true })
  const parts = Array.isArray(formatted) ? formatted.flat() : [formatted]

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            aria-controls={controls}
            aria-expanded={expanded}
            aria-label={label}
            aria-pressed={pressed}
            className="workspace-sidebar-toggle"
            data-active={active || undefined}
            onClick={onClick}
            size="icon-xs"
            variant="ghost"
          >
            <span className="workspace-icon" aria-hidden="true">
              {icon}
            </span>
          </Button>
        }
      />
      <TooltipPopup side="bottom" sideOffset={6}>
        <span className="inline-flex items-center gap-1.5">
          <span>{label}</span>
          <KbdGroup>
            {parts.map((part) => (
              <Kbd key={part}>{part}</Kbd>
            ))}
          </KbdGroup>
        </span>
      </TooltipPopup>
    </Tooltip>
  )
})
