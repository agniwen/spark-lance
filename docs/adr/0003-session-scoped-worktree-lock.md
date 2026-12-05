---
status: accepted
---

# Session-Scoped Worktree Lock

Worktree isolation is chosen on a Draft Session (`local` vs. `worktree`) and locked once the first message is sent, keeping the sidebar two-level (`Project -> Session`) instead of adding a third Worktree level.

## Considered Options

- **Explicit Worktree tree level (`Project -> Worktree -> Session`)**: Makes worktrees browsable as first-class sidebar nodes, but adds navigation depth and clutter for everyday tasks.
- **Session-scoped isolation with first-message lock**: Preserves a flat two-level sidebar while preventing mid-session directory switches that would invalidate agent context or terminal `cwd`.

## Consequences

- Managed worktrees live in an app-managed directory (with macOS Spotlight indexing disabled via `.metadata_never_index`) and check out a named branch (`spark/<slug>`) rather than a detached `HEAD`.
- Archiving or deleting a Session checks for uncommitted changes or unmerged commits and requires explicit user confirmation before removing a dirty worktree.
- Changing isolation mode after a Session has started requires creating or forking a new Session rather than mutating the active Session's directories in place.
