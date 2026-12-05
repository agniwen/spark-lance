# Spark Lance

Spark Lance is a desktop workbench for collaborating with external coding agents across local projects and multi-panel task workspaces.

## Language

**Project**:
A named workspace container that groups one or more local root directories and the sessions created within them.
_Avoid_: Repo, Repository, Folder, Workspace

**Session**:
A single task workspace that owns its working directories, optional worktree isolation, lifecycle status, and tiled panel layout.
_Avoid_: Tab, Thread, Window

**Scratch Session**:
A lightweight session that is not attached to any project or local directory, used for quick questions and brainstorming.
_Avoid_: Global Session, Temp Tab

**Draft Session**:
A newly created session before its first message is sent, during which its working directory mode can still be changed.
_Avoid_: Unsaved Tab, New Session

**Panel**:
An individual functional view tiled inside a session; `Primary Chat`, `Diff`, and `Terminal` are singletons per session (with `Terminal` supporting internal tabs), while `Side Chat` allows multiple instances.
_Avoid_: Pane, Grid Cell, Widget

**Primary Chat**:
The anchor chat panel created with every session that defines its default title and cannot be closed independently of the session.
_Avoid_: Main Pane, Root Chat

**Side Chat**:
An auxiliary chat panel within a session for parallel exploration or secondary tasks that can be opened in multiples and closed freely.
_Avoid_: Sub-chat, Auxiliary pane

**Worktree**:
An isolated Git checkout on a dedicated branch managed for a single-repository project's session so parallel tasks do not collide.
_Avoid_: Sandbox, Clone
