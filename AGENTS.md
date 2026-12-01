# Agent notes

## Schemas

oRPC contracts take Standard Schema validators. Use named imports from `zod/mini`.

```ts
import { enum as zEnum, minLength, object, string, trim } from 'zod/mini'

const prompt = string().check(trim(), minLength(1))
```

- Do not import from `zod`. That barrel pulls the classic API into the main process bundle.
- Do not import `{ z }` or `import * as z` from `zod/mini`. The `z` object keeps the whole mini API.
- Rename `enum` on import. It is a reserved word.
- Mini schemas use `.check(trim(), minLength(1))`. They do not have `.trim().min(1)`.
- Keep schemas in `src/shared`. Renderer code imports the contract only as a type, so the validators stay in the main process.
