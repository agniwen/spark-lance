import {
  ArchiveIcon,
  ChevronRightIcon,
  FolderIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  MoreIcon,
  NewChatIcon,
  PlusIcon,
  SettingsIcon,
  WarningIcon,
  TrashIcon
} from '@renderer/components/icons'
import type { IconComponent } from '@renderer/components/icons'
import { WorkspaceSidebarLink } from '@renderer/components/layout/workspace/workspace-sidebar-link'
import { Button } from '@renderer/components/ui/button'
import { Menu, MenuItem, MenuPopup, MenuTrigger } from '@renderer/components/ui/menu'
import { ScrollArea } from '@renderer/components/ui/scroll-area'
import { matchesShortcut } from '@renderer/lib/shortcuts'
import { settingsBlockedAtom } from '@renderer/state/workspace/settings-atoms'
import { shortcutsAtom } from '@renderer/state/workspace/shortcut-atoms'
import { sidebarCollapsedProjectsAtom } from '@renderer/state/workspace/session-ui-store'
import {
  sidebarProjectsOpenAtom,
  sidebarScratchOpenAtom
} from '@renderer/state/workspace/sidebar-atoms'
import type { ProjectDto, SessionDto } from '../../../../../shared/contract'
import { Link } from '@tanstack/react-router'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/react/collapsible'
import { useAtom, useAtomValue } from 'jotai'
import type { WritableAtom } from 'jotai'
import { useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode, Ref } from 'react'
import type { SessionAttentionStatus } from './session-context'

export interface SidebarSessionItem {
  readonly session: SessionDto
  readonly isDraft: boolean
  readonly attentionStatus: SessionAttentionStatus
}

function SidebarSection({
  title,
  openAtom,
  actionLabel,
  actionIcon: ActionIcon,
  onAction,
  children
}: {
  readonly title: string
  readonly openAtom: WritableAtom<boolean, [boolean], void>
  readonly actionLabel: string
  readonly actionIcon: IconComponent
  readonly onAction: () => void
  readonly children: ReactNode
}): React.JSX.Element {
  const [open, setOpen] = useAtom(openAtom)

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <div className="workspace-section-header">
        <CollapsibleTrigger className="workspace-navigation-label workspace-section-toggle">
          {title}
          <ChevronRightIcon aria-hidden="true" size={14} />
        </CollapsibleTrigger>
        <Button
          aria-label={actionLabel}
          className="workspace-section-action"
          onClick={onAction}
          size="icon-xs"
          title={actionLabel}
          variant="ghost"
        >
          <ActionIcon className="size-4" />
        </Button>
      </div>
      <CollapsiblePanel>{children}</CollapsiblePanel>
    </Collapsible>
  )
}

function InlineNameInput({
  label,
  title,
  onFinish
}: {
  readonly label: string
  readonly title: string
  readonly onFinish: (title: string) => void
}): React.JSX.Element {
  const inputRef = useRef<HTMLInputElement>(null)
  const cancelled = useRef(false)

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
      className="workspace-tab-name-input"
      defaultValue={title}
      onBlur={(event) => onFinish(cancelled.current ? '' : event.currentTarget.value.trim())}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.nativeEvent.isComposing || (event.key !== 'Enter' && event.key !== 'Escape')) {
          return
        }
        event.preventDefault()
        cancelled.current = event.key === 'Escape'
        const input = event.currentTarget
        const link = input.parentElement?.querySelector<HTMLElement>('a, button')
        input.blur()
        link?.focus()
      }}
    />
  )
}

function SessionRow({
  item,
  editingId,
  onStartEdit,
  onFinishEdit,
  onArchiveSession
}: {
  readonly item: SidebarSessionItem
  readonly editingId: string | null
  readonly onStartEdit: (id: string) => void
  readonly onFinishEdit: (id: string, nextTitle: string) => void
  readonly onArchiveSession: (session: SessionDto, origin: HTMLElement) => void
}): React.JSX.Element {
  const { session, attentionStatus } = item
  const isEditing = editingId === session.id
  const keys = useAtomValue(shortcutsAtom)

  return (
    <div className="workspace-tab-row">
      <Button
        aria-label={session.title}
        className="workspace-sidebar-link"
        onDoubleClick={() => onStartEdit(session.id)}
        onKeyDown={(event) => {
          if (event.repeat || event.defaultPrevented) {
            return
          }
          if (matchesShortcut(event.nativeEvent, keys.archiveSession)) {
            event.preventDefault()
            onArchiveSession(session, event.currentTarget)
          } else if (matchesShortcut(event.nativeEvent, keys.renameSession)) {
            event.preventDefault()
            onStartEdit(session.id)
          }
        }}
        render={<Link params={{ sessionId: session.id }} to="/sessions/$sessionId" />}
        size="sm"
        variant="ghost"
      >
        <span className={isEditing ? 'invisible truncate' : 'truncate'}>{session.title}</span>
        {!isEditing && attentionStatus !== 'idle' ? (
          <span className="workspace-session-dot" data-status={attentionStatus} />
        ) : null}
        {!isEditing && session.branch ? (
          <span className="workspace-session-branch truncate" title={session.branch}>
            {session.branch}
          </span>
        ) : null}
      </Button>
      {isEditing ? (
        <InlineNameInput
          label="Session name"
          onFinish={(nextTitle) => onFinishEdit(session.id, nextTitle)}
          title={session.title}
        />
      ) : null}
      <button
        aria-label={`Archive ${session.title}`}
        className="workspace-tab-close"
        onClick={(event) => onArchiveSession(session, event.currentTarget)}
        tabIndex={-1}
        title="Archive session"
        type="button"
      >
        <ArchiveIcon aria-hidden="true" className="size-3.5" />
      </button>
    </div>
  )
}

export interface SessionsSidebarProps {
  readonly sidebarRef: Ref<HTMLElement>
  readonly projects: ReadonlyArray<ProjectDto>
  readonly activeSessions: ReadonlyArray<SidebarSessionItem>
  readonly onAddProject: () => void
  readonly onAddProjectRoot: (project: ProjectDto) => void
  readonly onRenameProject: (projectId: string, name: string) => void
  readonly onRequestRemoveProject: (project: ProjectDto, origin: HTMLElement) => void
  readonly onCreateDraftSession: (projectId: string | null) => void
  readonly onRenameSession: (sessionId: string, title: string) => void
  readonly onRequestArchiveSession: (session: SessionDto, origin: HTMLElement) => void
}

export function SessionsSidebar({
  sidebarRef,
  projects,
  activeSessions,
  onAddProject,
  onAddProjectRoot,
  onRenameProject,
  onRequestRemoveProject,
  onCreateDraftSession,
  onRenameSession,
  onRequestArchiveSession
}: SessionsSidebarProps): React.JSX.Element {
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null)
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null)
  const settingsBlocked = useAtomValue(settingsBlockedAtom)
  const [collapsedProjects, setCollapsedProjects] = useAtom(sidebarCollapsedProjectsAtom)

  // Hide unpersisted draft sessions in the sidebar until they are saved to SQLite.
  // 未写入 SQLite 的内存草稿 Session 不在侧边栏展示，避免出现无意义的占位项。
  const persistedSessions = activeSessions.filter((item) => !item.isDraft)
  const scratchSessions = persistedSessions.filter((item) => item.session.projectId === null)
  const sessionsByProject = new Map<string, Array<SidebarSessionItem>>()
  for (const item of persistedSessions) {
    if (item.session.projectId) {
      const list = sessionsByProject.get(item.session.projectId)
      if (list) {
        list.push(item)
      } else {
        sessionsByProject.set(item.session.projectId, [item])
      }
    }
  }

  function toggleProject(projectId: string): void {
    setCollapsedProjects((current) => {
      const next = new Set(current)
      if (next.has(projectId)) {
        next.delete(projectId)
      } else {
        next.add(projectId)
      }
      return next
    })
  }

  return (
    <nav ref={sidebarRef} className="workspace-navigation" aria-label="Workspace">
      <Button
        className="workspace-sidebar-link"
        onClick={() => onCreateDraftSession(null)}
        size="sm"
        variant="ghost"
      >
        <span className="workspace-icon" aria-hidden="true" data-icon="inline-start">
          <NewChatIcon />
        </span>
        <span className="truncate">New chat</span>
      </Button>
      <ScrollArea className="min-h-0 flex-1" scrollFade>
        <div className="grid gap-3">
          <SidebarSection
            actionIcon={PlusIcon}
            actionLabel="New scratch session"
            onAction={() => onCreateDraftSession(null)}
            openAtom={sidebarScratchOpenAtom}
            title="Scratch"
          >
            <div className="grid gap-0.5">
              {scratchSessions.map((item) => (
                <SessionRow
                  editingId={editingSessionId}
                  item={item}
                  key={item.session.id}
                  onArchiveSession={onRequestArchiveSession}
                  onFinishEdit={(id, nextTitle) => {
                    setEditingSessionId(null)
                    if (nextTitle && nextTitle !== item.session.title) {
                      onRenameSession(id, nextTitle)
                    }
                  }}
                  onStartEdit={setEditingSessionId}
                />
              ))}
            </div>
          </SidebarSection>

          <SidebarSection
            actionIcon={FolderPlusIcon}
            actionLabel="Add project"
            onAction={onAddProject}
            openAtom={sidebarProjectsOpenAtom}
            title="Projects"
          >
            {projects.length === 0 ? (
              <Button
                className="workspace-sidebar-link text-muted-foreground"
                onClick={onAddProject}
                size="sm"
                variant="ghost"
              >
                <span className="workspace-icon" aria-hidden="true" data-icon="inline-start">
                  <FolderPlusIcon />
                </span>
                <span className="truncate">Add local folder…</span>
              </Button>
            ) : (
              <div className="grid gap-2">
                {projects.map((project) => {
                  const isCollapsed = collapsedProjects.has(project.id)
                  const projectSessions = sessionsByProject.get(project.id) ?? []
                  const isEditingProject = editingProjectId === project.id

                  return (
                    <div className="workspace-project-group" key={project.id}>
                      <div className="workspace-project-header">
                        <button
                          aria-expanded={!isCollapsed}
                          className="workspace-project-toggle"
                          onClick={() => toggleProject(project.id)}
                          type="button"
                        >
                          <span className="workspace-icon" aria-hidden="true">
                            {isCollapsed ? <FolderIcon /> : <FolderOpenIcon />}
                          </span>
                          <span className={isEditingProject ? 'invisible truncate' : 'truncate'}>
                            {project.name}
                          </span>
                          {project.roots.length > 1 ? (
                            <span className="workspace-project-roots-count">
                              {project.roots.length}
                            </span>
                          ) : null}
                        </button>

                        {isEditingProject ? (
                          <InlineNameInput
                            label="Project name"
                            onFinish={(nextName) => {
                              setEditingProjectId(null)
                              if (nextName && nextName !== project.name) {
                                onRenameProject(project.id, nextName)
                              }
                            }}
                            title={project.name}
                          />
                        ) : null}

                        <div className="workspace-project-actions">
                          <button
                            aria-label={`New session in ${project.name}`}
                            className="workspace-section-action"
                            onClick={() => onCreateDraftSession(project.id)}
                            title="New session"
                            type="button"
                          >
                            <PlusIcon />
                          </button>
                          <Menu>
                            <MenuTrigger
                              render={
                                <button
                                  aria-label={`${project.name} options`}
                                  className="workspace-section-action"
                                  type="button"
                                >
                                  <MoreIcon />
                                </button>
                              }
                            />
                            <MenuPopup align="start" side="bottom" sideOffset={4}>
                              <MenuItem onSelect={() => onAddProjectRoot(project)}>
                                <FolderPlusIcon />
                                <span>Add root folder</span>
                              </MenuItem>
                              <MenuItem onSelect={() => setEditingProjectId(project.id)}>
                                <FolderIcon />
                                <span>Rename project</span>
                              </MenuItem>
                              <MenuItem
                                onSelect={() => onRequestRemoveProject(project, document.body)}
                              >
                                <TrashIcon />
                                <span>Remove project</span>
                              </MenuItem>
                            </MenuPopup>
                          </Menu>
                        </div>
                      </div>

                      {!isCollapsed ? (
                        <div className="workspace-project-sessions">
                          {projectSessions.map((item) => (
                            <SessionRow
                              editingId={editingSessionId}
                              item={item}
                              key={item.session.id}
                              onArchiveSession={onRequestArchiveSession}
                              onFinishEdit={(id, nextTitle) => {
                                setEditingSessionId(null)
                                if (nextTitle && nextTitle !== item.session.title) {
                                  onRenameSession(id, nextTitle)
                                }
                              }}
                              onStartEdit={setEditingSessionId}
                            />
                          ))}
                        </div>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            )}
          </SidebarSection>
        </div>
      </ScrollArea>
      <div className="workspace-navigation-footer">
        <WorkspaceSidebarLink to="/settings" icon={settingsBlocked ? WarningIcon : SettingsIcon}>
          {settingsBlocked ? 'Settings need attention' : 'Settings'}
        </WorkspaceSidebarLink>
      </div>
    </nav>
  )
}
