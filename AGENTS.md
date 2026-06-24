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

<!-- convex-ai-start -->

This project uses [Convex](https://convex.dev) as its backend.

When working on Convex code, **always read
`convex/_generated/ai/guidelines.md` first** for important guidelines on
how to correctly use Convex APIs and patterns. The file contains rules that
override what you may have learned about Convex from training data.

Convex agent skills for common tasks can be installed by running
`npx convex ai-files install`.

<!-- convex-ai-end -->
