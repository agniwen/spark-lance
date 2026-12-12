# Agent notes

## ACP harness compatibility

- For every ACP feature or fix, assess compatibility with **Codex, Antigravity, Claude Code, Grok, Pi, and OpenCode**. Include all six even if a harness does not yet have a built-in provider.
- Prefer shared ACP methods and notifications. Use negotiated capabilities where available and isolate any harness-specific behavior in the adapter.
- Route model, reasoning effort and speed through the shared composer `ModelPicker`. Prefer ACP `configOptions` over mirrored legacy modes, preserve the harness's IDs and values on write, and keep independent approval and agent modes separate.
- Check the affected behavior for each harness against its CLI or adapter version. Note any gaps, fallback behavior, and unverified cases. For session titles, check automatic title updates and manual rename sync separately.

## Schemas

oRPC contracts take Standard Schema validators. Define schemas with `type` from `arktype`.

```ts
import { type } from 'arktype'

const prompt = type('string.trim').to('string >= 1')
```

- `electron.vite.config.ts` precompiles main-process schemas with `@ark/aot`, so keep schema definitions statically analyzable (no dynamic runtime values inside `type(...)`).
- Keep schemas in `src/shared`. Renderer code imports the contract only as a type, so the validators stay in the main process.

## Dialogs

- For data-driven `Dialog` and `AlertDialog` components, use `useDialogState` from `@renderer/hooks/use-dialog-state`. Bind `open` and `onOpenChangeComplete` to the root. Call `close()` to start the exit and keep rendering from `target` until the hook clears it after the transition.
- Keep the displayed values and progress state stable through exit, even when a mutation refreshes the underlying list. Avoid fixed cleanup timers.
- When changing a dialog, check its exit and rapid reopening in Electron against [the rendering criteria](design.md#5-渲染验收).
