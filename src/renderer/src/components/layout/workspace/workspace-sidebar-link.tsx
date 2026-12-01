import { Button } from '@renderer/components/ui/button'
import { Link } from '@tanstack/react-router'
import type { ComponentProps, ReactNode } from 'react'
import type { Icon } from '@phosphor-icons/react/dist/lib/types'

interface WorkspaceSidebarLinkProps {
  to: ComponentProps<typeof Link>['to']
  icon: Icon
  children: ReactNode
}

export function WorkspaceSidebarLink({
  to,
  icon: Icon,
  children
}: WorkspaceSidebarLinkProps): React.JSX.Element {
  return (
    <Button
      className="workspace-sidebar-link"
      render={<Link to={to} activeOptions={{ exact: true }} />}
      size="lg"
      variant="ghost"
    >
      <span className="workspace-icon" aria-hidden="true" data-icon="inline-start">
        <Icon className="size-4.5" size={18} />
      </span>
      <span className="truncate">{children}</span>
    </Button>
  )
}
