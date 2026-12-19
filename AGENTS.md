# AGENTS

Core priorities, in order: **performance**, **reliability**, **maintainability**.

## Conventions

- Convex is the source of truth for roles and all authorisation; enforce every check server-side in Convex functions.
- Query data through `convexQuery` from `@convex-dev/react-query` and TanStack Query: `useSuspenseQuery` where the server render needs the data, `useQuery` elsewhere. A loader that must server-render a query uses `context.queryClient.query({ ...convexQuery(...), staleTime: "static" })`. Mutations, actions, `usePaginatedQuery` and imperative `useConvex()` calls stay on `convex/react`.
- Schema is not in production: change it freely and reset the dev DB. No migrations or fallbacks.
- A field the live deployment's documents won't have must be optional with a defaulting read, or the documents updated before tagging.
- Extract duplicated logic. Change existing code rather than bolting on workarounds.
- Prefer a rule option or a scoped `overrides` entry to an inline disable.
- Use sentence case in user-facing copy, including headings, labels, and errors. Capitalise the first word and proper nouns; glossary terms are common nouns ("Contact the organisation"). Use [GLOSSARY.md](GLOSSARY.md) for vocabulary: British "organisation" in copy, US `organization` or `org` in code.
- Build UI from `src/components/ui`; add a missing primitive with `pnpm dlx shadcn@latest add @coss/<name>`.

## Effect

`effect` is the only Result and typed-error library; Zod stays for schemas.

- Errors are `class X extends Data.TaggedError("X")<{ ... }> {}`. Throw only defects (`@/shared/defects`), a `ConvexError` that rejects a Convex request, or a rejection an external contract requires at its adapter.
- Convex queries and mutations: no Effect runtime (timers throw). Domain code returns `Result.Result<A, E>`; handlers map it to a `kind` union.
- Convex actions: Effect programs, one `Context.Service` per third-party SDK.
- Server routes and the MCP HTTP handler: a `ManagedRuntime` and one edge runner mapping tagged errors to a `Response`.
- React client, deploy CLI and scripts: `Result`, `Data` and `Match` only.
- Effect is v4; verify APIs in `.repos/effect/packages/effect/src/`: `Context.Service` (no `ServiceMap` or `Context.Tag`), `Result` (no `Either`), and `Effect.fromResult` to use a `Result` in `Effect.gen`.
- Branch on `_tag` with `Match` (`Match.tags`, `Match.exhaustive`), or `Effect.catchTags` inside Effect programs; branch on Convex `kind` unions with a `switch` ending in `casesHandled`.

## Task completion

Run `pnpm check:changed` before a task is complete: it formats the changed files, lints and typechecks the whole project, runs the tests and React Doctor, and checks dead code, then prints what ran and what it skipped. CI runs the whole-repo scripts in `package.json`.

## Pull requests

Before opening or updating a PR, read [the PR template](.github/pull_request_template.md) and fill every `##` section in order.

## Linting

Every oxlint rule message names the fix, so read it before adding a suppression, and a suppression says why inline with `-- reason`. Document exported symbols with `/** JSDoc */` blocks. Other comments are banned: keep only a short label and an upstream URL, a licence header, a tool directive, or a `SAFETY:` justification beside a type assertion. The code says what it does; a test says why it matters. The `require-readable-spacing` autofix needs the order `pnpm exec oxlint --fix`, `pnpm run format`, `pnpm run lint`.

Three scoped exceptions keep the anti-slop rules out of code whose whole job is dynamic input (`src/features/badges/badges-form-props.ts`, `tools/oxlint/huia.mjs` and its test). Do not widen them.

Bound every Convex query with `.take()`, `.paginate()` or `toCappedList`. Disable `no-collect-in-query` only for a child collection that is small by construction, and say why.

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

# Git forge

This project uses a two-way synced mirror with GitCafe.

If `origin` is git.cafe, push to `origin`, open, track, and merge PRs with `cafe`.

## Vendored repositories

- `.repos/effect` is read-only Effect source at the installed version; never edit or import from it.
- Before writing Effect code, read `.repos/effect/LLMS.md` and check APIs against `.repos/effect/packages/effect/src` and its tests.
- Run `pnpm sync:repos` after changing the `effect` dependency.

## Agent skills

Issue tracking, triage labels and domain docs: see [docs/agents/](docs/agents/).
