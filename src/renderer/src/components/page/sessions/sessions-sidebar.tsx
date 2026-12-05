import { ArchiveIcon } from '@phosphor-icons/react/dist/csr/Archive'
import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react/dist/csr/ArrowCounterClockwise'
import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown'
import { CaretRightIcon } from '@phosphor-icons/react/dist/csr/CaretRight'
import { ChatCircleIcon } from '@phosphor-icons/react/dist/csr/ChatCircle'
import { DotsThreeIcon } from '@phosphor-icons/react/dist/csr/DotsThree'
import { FolderIcon } from '@phosphor-icons/react/dist/csr/Folder'
import { FolderPlusIcon } from '@phosphor-icons/react/dist/csr/FolderPlus'
import { GearIcon } from '@phosphor-icons/react/dist/csr/Gear'
import { GitBranchIcon } from '@phosphor-icons/react/dist/csr/GitBranch'
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus'
import { TrashIcon } from '@phosphor-icons/react/dist/csr/Trash'
import { WorkspaceSidebarLink } from '@renderer/components/layout/workspace/workspace-sidebar-link'
import { Button } from '@renderer/components/ui/button'
import { Menu, MenuItem, MenuPopup, MenuTrigger } from '@renderer/components/ui/menu'
import { ScrollArea } from '@renderer/components/ui/scroll-area'
import {
  sidebarArchivedOpenAtom,
  sidebarCollapsedProjectsAtom
} from '@renderer/state/workspace/session-ui-store'
import type { ProjectDto, SessionDto } from '../../../../../shared/contract'
import { Link } from '@tanstack/react-router'
import { useAtom } from 'jotai'
import { useLayoutEffect, useRef, useState } from 'react'
import type { Ref } from 'react'
import type { SessionAttentionStatus } from './session-context'

export interface SidebarSessionItem {
  readonly session: SessionDto
  readonly isDraft: boolean
  readonly attentionStatus: SessionAttentionStatus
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

  return (
    <div className="workspace-tab-row" key={session.id}>
      <Button
        aria-label={session.title}
        className="workspace-sidebar-link"
        onDoubleClick={() => onStartEdit(session.id)}
        onKeyDown={(event) => {
          if (event.repeat || (event.key !== 'Delete' && event.key !== 'F2')) {
            return
          }
          event.preventDefault()
          if (event.key === 'Delete') {
            onArchiveSession(session, event.currentTarget)
          } else {
            onStartEdit(session.id)
          }
        }}
        render={<Link params={{ sessionId: session.id }} to="/sessions/$sessionId" />}
        size="sm"
        variant="ghost"
      >
        <span className="workspace-icon" aria-hidden="true" data-icon="inline-start">
          {attentionStatus === 'idle' ? (
            <ChatCircleIcon className="size-3.5" size={14} />
          ) : (
            <span className="workspace-session-dot" data-status={attentionStatus} />
          )}
        </span>
        <span className={isEditing ? 'invisible truncate' : 'truncate'}>{session.title}</span>
        {!isEditing && session.branch ? (
          <span className="workspace-session-branch" title={session.branch}>
            <GitBranchIcon size={10} />
            <span className="truncate">{session.branch}</span>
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
        <ArchiveIcon aria-hidden="true" size={12} />
      </button>
    </div>
  )
}

export interface SessionsSidebarProps {
  readonly sidebarRef: Ref<HTMLElement>
  readonly projects: ReadonlyArray<ProjectDto>
  readonly activeSessions: ReadonlyArray<SidebarSessionItem>
  readonly archivedSessions: ReadonlyArray<SessionDto>
  readonly onAddProject: () => void
  readonly onAddProjectRoot: (project: ProjectDto) => void
  readonly onRenameProject: (projectId: string, name: string) => void
  readonly onRequestRemoveProject: (project: ProjectDto, origin: HTMLElement) => void
  readonly onCreateDraftSession: (projectId: string | null) => void
  readonly onRenameSession: (sessionId: string, title: string) => void
  readonly onRequestArchiveSession: (session: SessionDto, origin: HTMLElement) => void
  readonly onRestoreSession: (sessionId: string) => void
  readonly onDeleteSession: (session: SessionDto) => void
}

export function SessionsSidebar({
  sidebarRef,
  projects,
  activeSessions,
  archivedSessions,
  onAddProject,
  onAddProjectRoot,
  onRenameProject,
  onRequestRemoveProject,
  onCreateDraftSession,
  onRenameSession,
  onRequestArchiveSession,
  onRestoreSession,
  onDeleteSession
}: SessionsSidebarProps): React.JSX.Element {
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null)
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null)
  const [collapsedProjects, setCollapsedProjects] = useAtom(sidebarCollapsedProjectsAtom)
  const [archivedOpen, setArchivedOpen] = useAtom(sidebarArchivedOpenAtom)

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
      <ScrollArea className="min-h-0 flex-1" scrollFade>
        <div className="grid gap-3">
          <div>
            <div className="workspace-section-header">
              <p className="workspace-navigation-label">Scratch</p>
              <button
                aria-label="New scratch session"
                className="workspace-section-action"
                onClick={() => onCreateDraftSession(null)}
                title="New scratch session"
                type="button"
              >
                <PlusIcon size={13} />
              </button>
            </div>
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
          </div>

          <div>
            <div className="workspace-section-header">
              <p className="workspace-navigation-label">Projects</p>
              <button
                aria-label="Add project"
                className="workspace-section-action"
                onClick={onAddProject}
                title="Add project"
                type="button"
              >
                <FolderPlusIcon size={13} />
              </button>
            </div>

            {projects.length === 0 ? (
              <Button
                className="workspace-sidebar-link text-muted-foreground"
                onClick={onAddProject}
                size="sm"
                variant="ghost"
              >
                <span className="workspace-icon" aria-hidden="true" data-icon="inline-start">
                  <FolderPlusIcon className="size-3.5" size={14} />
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
                          {isCollapsed ? <CaretRightIcon size={11} /> : <CaretDownIcon size={11} />}
                          <span className="workspace-icon" aria-hidden="true">
                            <FolderIcon className="size-3.5" size={14} />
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
                            <PlusIcon size={12} />
                          </button>
                          <Menu>
                            <MenuTrigger
                              render={
                                <button
                                  aria-label={`${project.name} options`}
                                  className="workspace-section-action"
                                  type="button"
                                >
                                  <DotsThreeIcon size={13} />
                                </button>
                              }
                            />
                            <MenuPopup align="start" side="bottom" sideOffset={4}>
                              <MenuItem onSelect={() => onAddProjectRoot(project)}>
                                <FolderPlusIcon size={14} />
                                <span>Add root folder</span>
                              </MenuItem>
                              <MenuItem onSelect={() => setEditingProjectId(project.id)}>
                                <FolderIcon size={14} />
                                <span>Rename project</span>
                              </MenuItem>
                              <MenuItem
                                onSelect={() => onRequestRemoveProject(project, document.body)}
                              >
                                <TrashIcon size={14} />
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
          </div>

          {archivedSessions.length > 0 ? (
            <div>
              <button
                aria-expanded={archivedOpen}
                className="workspace-project-toggle workspace-archived-toggle"
                onClick={() => setArchivedOpen((open) => !open)}
                type="button"
              >
                {archivedOpen ? <CaretDownIcon size={11} /> : <CaretRightIcon size={11} />}
                <span>Archived ({archivedSessions.length})</span>
              </button>
              {archivedOpen ? (
                <div className="mt-1 grid gap-0.5">
                  {archivedSessions.map((session) => (
                    <div className="workspace-archived-row" key={session.id}>
                      <span className="truncate text-xs text-muted-foreground">
                        {session.title}
                      </span>
                      <div className="flex items-center gap-0.5">
                        <button
                          aria-label={`Restore ${session.title}`}
                          className="workspace-section-action"
                          onClick={() => onRestoreSession(session.id)}
                          title="Restore session"
                          type="button"
                        >
                          <ArrowCounterClockwiseIcon size={12} />
                        </button>
                        <button
                          aria-label={`Delete ${session.title}`}
                          className="workspace-section-action"
                          onClick={() => onDeleteSession(session)}
                          title="Delete permanently"
                          type="button"
                        >
                          <TrashIcon size={12} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </ScrollArea>
      <div className="workspace-navigation-footer">
        <WorkspaceSidebarLink to="/settings" icon={GearIcon}>
          Settings
        </WorkspaceSidebarLink>
      </div>
    </nav>
  )
}
