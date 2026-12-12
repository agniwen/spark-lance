# Agent notes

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
