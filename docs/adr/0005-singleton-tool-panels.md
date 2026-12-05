---
status: accepted
---

# Singleton Tool Panels and Multi-Instance Side Chats

Within a Session, `Primary Chat`, `Diff`, and `Terminal` are singletons (at most one tiled instance each), while `Side Chat` may be opened in multiple instances.

## Considered Options

- **Allow multiple tiled Terminals and Diffs**: Flexible, but quickly fragments the tiling grid and creates redundant views of the same Session's `cwd` and Git state.
- **Singleton tool panels with internal Terminal tabs**: Keeps the 2D tiling layout focused (`Primary Chat` + optional `Side Chat`s + at most one `Diff` + at most one `Terminal` hosting multiple shell tabs).

## Consequences

- `panelRegistry` enforces `singleton: true` on `Diff` and `Terminal` (triggering "open" focuses the existing panel and disables duplicate creation while open).
- `Primary Chat` cannot be closed independently of the Session, whereas `Side Chat`, `Diff`, and `Terminal` can be closed freely.
- Multiple concurrent shells in a Session are managed as tabs inside the single `Terminal` panel rather than separate tiled panels.
