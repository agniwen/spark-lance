---
status: accepted
---

# Protocol-First Agent Integration

Spark Lance connects to external coding agents through standard protocols (such as ACP and local CLI bridges) rather than implementing an in-house agent execution loop.

## Considered Options

- **In-house agent loop**: Full control over tool calls and prompts, but duplicates fast-moving upstream CLI/agent capabilities and increases maintenance burden.
- **Protocol-first integration**: Focus engineering effort on the desktop workbench, multi-panel UX, worktree isolation, and unified approval flows while delegating reasoning and tool execution to external agents.

## Consequences

All host-to-agent interactions must go through an adapter boundary in the main process, and session/panel lifecycles must cleanly handle external process spawning, streaming cancellation, and approval prompts.
