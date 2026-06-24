# AGENTS

Core priorities, in order: **performance**, **reliability**, **maintainability**.

## Conventions

- Imports: `@/*` → `src`, `@/convex/*` → `convex`. Env from `@/lib/env` (client) and `@/lib/server-env` (server-only).
- `cn` is imported from `cnfast`.
- Add shadcn components with `pnpm dlx shadcn@latest add …`; never hand-author them. Prefer `native-select` over `select`.
- A link styled as a button uses `<Link className={cn(buttonVariants({}))}>`, never `<Button>`.
- Base UI uses render props, not `asChild`.
- Reuse layout/typography primitives in `@/components/primitives`.
- Convex is the source of truth for roles and all authorisation; enforce every check server-side in Convex functions.
- Schema is not in production: change it freely and reset the dev DB. No migrations or fallbacks.
- Extract duplicated logic. Change existing code rather than bolting on workarounds.
- Commits follow Conventional Commits.

## Task completion

Before a task is complete, these must pass:

```bash
pnpm lint
pnpm format
pnpm typecheck
```
