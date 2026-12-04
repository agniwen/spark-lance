# Agent notes

## Schemas

oRPC contracts take Standard Schema validators. Define schemas with `type` from `arktype`.

```ts
import { type } from 'arktype'

const prompt = type('string.trim').to('string >= 1')
```

- `electron.vite.config.ts` precompiles main-process schemas with `@ark/aot`, so keep schema definitions statically analyzable (no dynamic runtime values inside `type(...)`).
- Keep schemas in `src/shared`. Renderer code imports the contract only as a type, so the validators stay in the main process.
