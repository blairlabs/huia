# AGENTS

Huia is event registration and ticketing for one organisation: each deployment runs exactly one Organisation. Domain terms are in [GLOSSARY.md](GLOSSARY.md). Core priorities, in order: **performance**, **reliability**, **maintainability**.

## Product rules

- Convex is the source of truth for roles and authorisation. Enforce every check server-side in Convex functions; the UI only reflects it.
- The schema is not in production: change it freely and reset the dev DB, with no migrations or fallbacks. A field the live deployment's documents won't have must be optional with a defaulting read, or the documents updated before tagging.
- User-facing copy is sentence case: capitalise only the first word and proper nouns, so glossary terms are common nouns ("Contact the organisation"). Copy is British ("organisation"); code is US (`organization`, `org`).

## Taste

- Change existing code rather than bolting on a workaround, and extract duplicated logic.
- Read data through TanStack Query: `convexQuery` from `@convex-dev/react-query` with `useSuspenseQuery` where the server render needs the data, `useQuery` elsewhere. A loader that server-renders a query uses `context.queryClient.query({ ...convexQuery(...), staleTime: "static" })`. Mutations, actions, `usePaginatedQuery` and imperative `useConvex()` stay on `convex/react`.
- Disable `no-collect-in-query` only for a child collection that is small by construction, and name the bound in the reason.
- In tests, read a list item with `itemAt` (`@/shared/item-at-test-helper`), not `?.`, which lets a missing item pass quietly.
- Document exported symbols with `/** JSDoc */`.
- Prefer a lint rule option or a scoped `overrides` entry to an inline disable.

## Structure

- Code for one domain lives in flat files in `src/features/<domain>/`, even when another feature imports it. Domain-neutral code moves to `src/components/`, `src/hooks/` or `src/lib/` once a second feature needs it.
- Route files hold route config, loaders and small components; page UI comes from `src/features/`. Feature pages take plain props and never import `Route`.
- Add no barrel files. In `src/`, `convex/` and `shared/`, an `index` module belongs only in `src/routes/`.
- Keep PDF code lazy: the function that generates a PDF loads `@react-pdf/renderer` and the document module through `import()`, as `src/features/badges/pdf/generate-pdf.tsx` does. The document module itself uses static imports.
- Convex function paths in strings (`convex run`, scheduled job names in tests, docs) aren't typechecked: grep for them when you move or rename a function.

## Effect

`effect` is the only Result and typed-error library. Use Zod for forms, Convex arguments, stored data and MCP tools, and Effect Schema to decode data inside Effect programs. Don't migrate schemas between them. Return expected failures as values. Throw only a defect (`@/shared/defects`), a `ConvexError` that refuses a Convex request, or a rejection an external contract requires, at its adapter.

- Convex queries and mutations: no Effect runtime (its timers throw there). Domain code returns `Result.Result<A, E>`; handlers map it to a `kind` union.
- Convex actions: Effect programs run through `runConvexAction`, one `Context.Service` per third-party API, outbound HTTP on `effect/http`.
- Server routes and the MCP HTTP handler: a `ManagedRuntime` and one edge runner mapping tagged errors to a `Response`.
- React client: workflows may be Effect programs run through `runClientEffect`, which hands React a `Result`; never during render.
- Deploy CLI: an Effect program on `@effect/platform-bun` with `effect/cli`; `deploy/cli/exit.ts` maps tags to exit codes.
- Scripts: Effect programs on `@effect/platform-node`, with `effect/cli` where they take arguments. `scripts/lib/cli.ts` runs them; each script maps its failure tags to exit codes with `exitWith`.
- Tests: new tests of Effect programs use `it.effect` from `@effect/vitest`, which starts its clock at 0, or `it.live` where the program needs the real clock.
- Branch on Convex `kind` unions with a `switch` ending in `casesHandled`.
- Effect is v4, not the v3 most examples show: read `.repos/effect/LLMS.md` and check APIs against `.repos/effect/packages/effect/src` and its tests. `.repos/` is read-only reference; import from the installed `effect` package, and run `pnpm sync:repos` after changing its version.

## Logging

Every Convex log line is one JSON object: `level`, `message` and named fields.

- Convex actions log inside the program with `Effect.logError`, `logWarning` and `logInfo`, with the fields as one object that `satisfies LogFields`. Queries, mutations and code outside Effect use `writeLog` from `@/convex/lib/log`. Nothing else in `convex/` touches `console`.
- `error`: someone has to act, or something was lost; say what to do next. `warn`: it failed, but Huia retries or recovers. `info`: a rare event worth knowing about. Don't log a normal refusal, such as a wrong code or a full event.
- Give every ID a name, the same one in every file: `checkoutId`, `stripeSessionId`, `deliveryId`.
- Log an unknown error only as `...errorLogFields(cause)` from `@/shared/error-log-fields`, which replaces email addresses and Ticket tokens.
- Never log an email address, a Participant's name or answers, a Ticket token, a Verification code, a secret or a request body.

## Workflow

- Run `pnpm check:changed` before a task is complete. Lint with `pnpm lint`, not `vp lint`: the Effect rules load only through `effect-tsgo`.
- Never weaken a test to make it pass, and never re-run a failed test or CI job just to get a pass. Re-running is fine once you know the cause is outside your change, such as a network failure.
- Verify your work with the traits `check_traits` tool.
- Before opening or updating a PR, read [the PR template](.github/pull_request_template.md) and fill every `##` section in order.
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
