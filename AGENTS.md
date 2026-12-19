# AGENTS

Huia is event registration and ticketing for one organisation: each deployment runs exactly one Organisation. Domain terms are in [GLOSSARY.md](GLOSSARY.md). Core priorities, in order: **performance**, **reliability**, **maintainability**.

## Product rules

- Convex is the source of truth for roles and authorisation. Enforce every check server-side in Convex functions; the UI only reflects it.
- The schema is not in production: change it freely and reset the dev DB, with no migrations or fallbacks. A field the live deployment's documents won't have must be optional with a defaulting read, or the documents updated before tagging.
- User-facing copy is sentence case: capitalise only the first word and proper nouns, so glossary terms are common nouns ("Contact the organisation"). Copy is British ("organisation"); code is US (`organization`, `org`).

## Taste

- Change existing code rather than bolting on a workaround, and extract duplicated logic.
- Read data through TanStack Query: `convexQuery` from `@convex-dev/react-query` with `useSuspenseQuery` where the server render needs the data, `useQuery` elsewhere. A loader that server-renders a query uses `context.queryClient.query({ ...convexQuery(...), staleTime: "static" })`. Mutations, actions, `usePaginatedQuery` and imperative `useConvex()` stay on `convex/react`.
- Bound every Convex query with `.take()`, `.paginate()` or `toCappedList`.
- Build UI from `src/components/ui`; add a missing primitive with `pnpm dlx shadcn@latest add @coss/<name>`.
- Prefer a lint rule option or a scoped `overrides` entry to an inline disable.

## Effect

`effect` is the only Result and typed-error library; Zod stays for schemas.

- Convex queries and mutations: no Effect runtime (its timers throw there). Domain code returns `Result.Result<A, E>`; handlers map it to a `kind` union.
- Convex actions: Effect programs, one `Context.Service` per third-party SDK.
- Server routes and the MCP HTTP handler: a `ManagedRuntime` and one edge runner mapping tagged errors to a `Response`.
- React client, deploy CLI and scripts: `Result`, `Data` and `Match` only.
- Branch on `_tag` with `Match` or `Effect.catchTags`; branch on Convex `kind` unions with a `switch` ending in `casesHandled`.
- Effect is v4: read `.repos/effect/LLMS.md` and check APIs against `.repos/effect/packages/effect/src` and its tests, not memory. `.repos/` is read-only; run `pnpm sync:repos` after changing the `effect` dependency.

## Workflow

- Run `pnpm check:changed` before a task is complete; CI runs the whole-repo scripts.
- Before opening or updating a PR, read [the PR template](.github/pull_request_template.md) and fill every `##` section in order.
- `origin` may be the GitCafe mirror. If it is git.cafe, push to `origin`, and open, track and merge PRs with `cafe`.
- Issue tracking, triage labels and domain docs: [docs/agents/](docs/agents/).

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
