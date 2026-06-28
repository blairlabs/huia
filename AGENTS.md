# AGENTS

Core priorities, in order: **performance**, **reliability**, **maintainability**.

## Conventions

- Imports: `@/*` → `src`, `@/convex/*` → `convex`. Client env from `@/lib/env`; server secrets live in Convex env vars.
- Add shadcn components with `pnpm dlx shadcn@latest add …`. Pass `--overwrite` when adding a component that depends on others already in the repo (e.g. `button-group` updates `button`), or when re-adding/updating an existing shadcn file — otherwise the CLI may skip those dependencies and leave mismatched versions. Never hand-author shadcn components, except to fix linting failures. Use `Select`, `SelectTrigger`, `SelectContent`, `SelectItem` from `@/components/ui/select` for dropdowns.
- A link styled as a button uses `<Link className={cn(buttonVariants({}))}>`, never `<Button>`.
- Base UI uses render props, not `asChild`.
- Reuse layout/typography primitives in `@/components/layout` and `@/components/text`.
- When changing page layout or conditional UI, update the matching skeleton in `@/components/dashboard/skeletons` or `@/components/public/skeletons`.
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

## Convex

<!-- convex-ai-start -->

This project uses [Convex](https://convex.dev) as its backend.

When working on Convex code, **always read
`convex/_generated/ai/guidelines.md` first** for important guidelines on
how to correctly use Convex APIs and patterns. The file contains rules that
override what you may have learned about Convex from training data.

Convex agent skills for common tasks can be installed by running
`npx convex ai-files install`.

<!-- convex-ai-end -->

<!-- fallow:setup-hooks:start -->

## Fallow local gate

Before any `git commit` or `git push`, run `fallow audit --format json --quiet --explain --gate-marker agent`. If the verdict is `fail`, fix the reported findings before retrying. Treat JSON runtime errors like `{ "error": true, ... }` as non-blocking.

Audit defaults to `gate=new-only`: only findings introduced by the current changeset affect the verdict. Inherited findings on touched files are reported under `attribution` and annotated with `introduced: false`, but do not block the commit. Set `[audit] gate = "all"` in `fallow.toml` to gate every finding in changed files.

For non-skill agents, treat the task map below as the local onboarding source: run the listed fallow command before destructive edits, before commits, and before pull request handoff.

## Fallow task map

| When the agent is about to...     | Run                                                                                  |
| --------------------------------- | ------------------------------------------------------------------------------------ |
| delete an "unused" export or file | `fallow dead-code --trace <file>:<export>`                                           |
| delete an "unused" dependency     | `fallow dead-code --trace-dependency <name>`                                         |
| commit or open a PR               | `fallow audit --base <ref>`                                                          |
| prioritize refactoring            | `fallow health --hotspots --targets`                                                 |
| ask who owns code                 | `fallow health --ownership`                                                          |
| check untested-but-reachable code | `fallow health --coverage-gaps`                                                      |
| consolidate duplication           | `fallow dupes --trace dup:<fingerprint>`                                             |
| find feature flags                | `fallow flags`                                                                       |
| surface security candidates       | `fallow security`                                                                    |
| understand a finding              | `fallow explain <issue-type>`                                                        |
| scope a monorepo                  | `--workspace <glob> / --changed-workspaces <ref>` (global flags, prefix any command) |

<!-- fallow:setup-hooks:end -->
