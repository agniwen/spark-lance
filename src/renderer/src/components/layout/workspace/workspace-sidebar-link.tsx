import { Button } from '@renderer/components/ui/button'
import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import type { WonderIcon } from '@wonder-design/icons-react'

type WorkspaceSidebarLinkProps =
  | {
      to: '/' | '/settings'
      icon: WonderIcon
      children: ReactNode
    }
  | {
      to: '/sessions/$sessionId'
      params: { sessionId: string }
      icon: WonderIcon
      children: ReactNode
    }

export function WorkspaceSidebarLink(props: WorkspaceSidebarLinkProps): React.JSX.Element {
  const { icon: Icon, children } = props
  const link =
    props.to === '/sessions/$sessionId' ? (
      <Link activeOptions={{ exact: true }} params={props.params} to={props.to} />
    ) : (
      <Link activeOptions={{ exact: true }} to={props.to} />
    )

  return (
    <Button className="workspace-sidebar-link" render={link} size="sm" variant="ghost">
      <span className="workspace-icon" aria-hidden="true" data-icon="inline-start">
        <Icon className="size-5" size={16} />
      </span>
      <span className="truncate">{children}</span>
    </Button>
  )
}
