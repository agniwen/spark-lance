---
status: accepted
---

# Multi-Root Projects

A Project may attach one or more local root directories (a multi-repo workspace) rather than enforcing a strict 1:1 mapping between a Project and a single directory.

## Considered Options

- **Single-root 1:1**: Simpler Git and `cwd` assumptions, but breaks down for monorepo-adjacent workflows (e.g., frontend + backend + shared SDK repos worked on together).
- **Multi-root Project**: One Project holds an ordered list of root directories, matching real cross-repo tasks without forcing separate projects.

## Consequences

- Session working directories and Git diff views must support multiple roots per Project instead of assuming a single `rootPath`.
- Multi-root Projects always run directly against their local directories and intentionally hide Worktree/Branch selection UI; Worktree isolation is offered only for single-Git-repository Projects.
