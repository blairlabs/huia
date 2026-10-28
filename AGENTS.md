# AGENTS

Core priorities, in order: **performance**, **reliability**, **maintainability**.

## Conventions

- Base UI uses render props, not `asChild`.
- A link styled as a button uses `<Link className={cn(buttonVariants({}))}>`, never `<Button>`.
- Convex is the source of truth for roles and all authorisation; enforce every check server-side in Convex functions.
- Schema is not in production: change it freely and reset the dev DB. No migrations or fallbacks.
- Extract duplicated logic. Change existing code rather than bolting on workarounds.
- Commit messages follow Conventional Commits.

## Task completion

Before a task is complete, these must pass:

```bash
pnpm run lint
pnpm run format
pnpm run typecheck
pnpm run fallow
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

## Agent skills

### Issue tracker

Issues live in GitHub Issues on `blairlabs/lectern` via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five-role vocabulary: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: root `CONTEXT.md` + `docs/adr/`. See `docs/agents/domain.md`.
