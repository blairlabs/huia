# AGENTS

Core priorities, in order: **performance**, **reliability**, **maintainability**.

## Conventions

- Base UI uses render props, not `asChild`.
- A link styled as a button uses `<Link className={cn(buttonVariants({}))}>`, never `<Button>`.
- Convex is the source of truth for roles and all authorisation; enforce every check server-side in Convex functions.
- Query data through `convexQuery` from `@convex-dev/react-query` and TanStack Query: `useSuspenseQuery` where the server render needs the data, `useQuery` elsewhere. A loader that must server-render a query uses `context.queryClient.query({ ...convexQuery(...), staleTime: "static" })`. Mutations, actions, `usePaginatedQuery` and imperative `useConvex()` calls stay on `convex/react`.
- Schema is not in production: change it freely and reset the dev DB. No migrations or fallbacks.
- Extract duplicated logic. Change existing code rather than bolting on workarounds.
- Commit messages follow Conventional Commits.

## Task completion

Before a task is complete, these must pass:

```bash
pnpm run lint
pnpm run format
pnpm run typecheck
pnpm run typecheck:convex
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

## Linting

`pnpm run lint` runs oxlint (config in `.oxlintrc.json`) with the Convex, TanStack Router, effects, regexp and vendored anti-slop plugins. Warnings and an unused `eslint-disable` both fail the run. Each invariant has a rule whose message names the fix:

- The anti-slop ruleset is vendored at `tools/oxlint/anti-slop` (provenance in `UPSTREAM.md`). Keep `@oxlint/plugins` pinned to the resolved `oxlint` version. Its `require-readable-spacing` rule autofixes blank lines: run `pnpm exec oxlint --fix`, then `pnpm run format`, then `pnpm run lint`. Its `require-safety-comment-for-type-assertion` rule requires a `// SAFETY: <invariant>` comment before every non-`as const` assertion. `no-runtime-typeof` allows `typeof` inside type predicates.
- Three scoped exceptions keep the anti-slop rules out of code whose whole job is dynamic input: `src/components/dashboard/printables/printables-form-props.ts` (TanStack Form's per-field value API is intentionally loose) and `tools/oxlint/lectern.mjs` plus its test (they inspect ESTree/JSON shapes). Do not widen these.
- Every public Convex function calls a guard at the top of its handler: `require*`, `assertLocalDeployment`, `isLocalDeployment`, `getMembership`, `getCurrentUser`, `getCurrentMembership` or `get*WithMembership`. A function that is public by design gets an inline disable with the reason on the line above.
- Type a `ctx.db.patch` object as `Partial<Doc<"table">>`.
- Pass the table name first to `ctx.db.get`, `patch`, `replace` and `delete`; never infer it from the ID type.
- `src/` imports values only from `convex/_generated` and the server-free `convex/lib` modules. The allowlist lives in `tools/oxlint/lectern.mjs` and the `src` override in `.oxlintrc.json`; keep both in step.
- Shared `convex/lib` modules import only allowlisted server-free modules, because `src/` bundles them into the browser.
- Read `window`, `document`, `navigator`, `localStorage` and `sessionStorage` in effects, handlers or lazy initialisers, never in a render body.
- Format dates, numbers and prices through `src/lib/format.ts`.
- Render a link styled as a button with `Link` and `buttonVariants`; see Conventions. `<Button render={<Link />}>` is also a link.
- Send all email through `sendEmail` in `convex/lib/resend.ts`. The Resend client is private; delivery status, cancellation and the webhook go through its exported wrappers.
- Bound every Convex query with `.take()`, `.paginate()` or `toCappedList`. Disable `no-collect-in-query` only for a child collection that is small by construction, and say why.

Prefer a rule option or a scoped `overrides` entry to an inline disable. Domain terms in UI copy and errors come from [CONTEXT.md](CONTEXT.md).

## Agent skills

### Issue tracker

Issues live in GitHub Issues on `blairlabs/lectern` via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five-role vocabulary: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: root `CONTEXT.md` + `docs/adr/`. See `docs/agents/domain.md`.
