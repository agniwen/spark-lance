import { Button } from '@renderer/components/ui/button'
import { Link } from '@tanstack/react-router'
import type { IconComponent } from '@renderer/components/icons'
import type { SettingsSearch } from '@renderer/routes/_workspace/settings'
import type { ReactNode } from 'react'

type WorkspaceSidebarLinkProps =
  | {
      to: '/'
      icon: IconComponent
      children: ReactNode
    }
  | {
      to: '/settings'
      search?: SettingsSearch
      active?: boolean
      icon: IconComponent
      children: ReactNode
    }
  | {
      to: '/sessions/$sessionId'
      params: { sessionId: string }
      icon: IconComponent
      children: ReactNode
    }

export function WorkspaceSidebarLink(props: WorkspaceSidebarLinkProps): React.JSX.Element {
  const { icon: Icon, children } = props
  const link =
    props.to === '/sessions/$sessionId' ? (
      <Link activeOptions={{ exact: true }} params={props.params} to={props.to} />
    ) : props.to === '/settings' ? (
      <Link
        activeOptions={{ exact: true, includeSearch: true }}
        search={props.search}
        to={props.to}
      />
    ) : (
      <Link activeOptions={{ exact: true }} to={props.to} />
    )

  return (
    <Button
      aria-current={props.to === '/settings' && props.active ? 'page' : undefined}
      className="workspace-sidebar-link"
      render={link}
      size="sm"
      variant="ghost"
    >
      <span className="workspace-icon" aria-hidden="true" data-icon="inline-start">
        <Icon />
      </span>
      <span className="truncate">{children}</span>
    </Button>
  )
}
