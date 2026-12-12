<div align="center">
  <img src="./build/icon.png" width="104" height="104" alt="" />
  <h1>Spark Lance</h1>
</div>

Spark Lance is a desktop developer tool for collaborating with coding agents.

**Coming soon.**

## Settings

Choose **Settings → {} → Open Settings Folder**, then edit `settings.json` in your preferred editor. The default directory is `~/.sparklance`. Set `SPARK_LANCE_HOME` before launching to choose a different directory. Spark Lance validates the file on save and keeps the last valid settings if parsing fails. See the [settings guide](docs/settings.md) for examples and recovery.

## Development

```bash
bun install
bun run dev
```

### Routing

Add renderer routes under `src/renderer/src/routes/`. TanStack Router generates `src/renderer/src/route-tree.gen.ts` during development and builds. Run `bun run generate-routes` to regenerate it on demand and include it with route changes.

### UI components

coss ui components live in `src/renderer/src/components/ui/`. Add components from the project root with `bunx --bun shadcn@latest add @coss/<component>`. Keep dependencies used only by the renderer in `devDependencies` so Electron packages them with the renderer bundle.

Keep shared window layout in `components/layout/` and page components in `components/page/`, relative to `src/renderer/src/`. A page that has several pieces gets its own folder there, such as `components/page/sessions/`. The root route only renders an outlet. The sidebar shell is the pathless `_workspace` route beneath it, and those pages provide sidebar navigation through `WorkspaceSidebarContent`. The sidebar width and visibility preferences live in `state/workspace/sidebar-atoms.ts`.

### Checks

Use kebab-case for TypeScript filenames. Route files still use TanStack Router's required tokens, such as `__root.tsx`.

```bash
bun run typecheck
bun run lint
bun run format:check
```

Run `bun run format` to apply formatting.

### Build and package

```bash
bun run build       # Build the application
bun run build:mac   # Package for macOS
bun run build:win   # Package for Windows
bun run build:linux # Package for Linux
```
