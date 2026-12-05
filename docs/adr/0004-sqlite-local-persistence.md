---
status: accepted
---

# SQLite for Local Persistence

The main process persists Projects, Sessions, tiling layouts, and session history in SQLite rather than flat JSON files.

## Considered Options

- **Flat JSON files**: Easy to bootstrap, but awkward for indexed queries, archiving filters, search, and incremental schema evolution.
- **SQLite**: Supports relational integrity (`projects`, `project_roots`, `sessions`), atomic updates, fast filtering, and explicit schema migrations from day one.

## Consequences

Main-process startup must run versioned SQLite migrations before serving renderer oRPC requests, and all persisted state changes flow through the main process.
