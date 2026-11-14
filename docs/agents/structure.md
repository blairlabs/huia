# File Structure

Where code lives, and how to decide when you add or move a file.

## Top level

```
src/
  routes/          URL tree: route config, loader, and a page component
  features/        one folder per domain
  components/      UI used by two or more features, plus ui/ (coss ui)
  hooks/           hooks used by two or more features
  lib/             app setup and primitives used by two or more features
shared/            server-free code imported by both src/ and convex/
convex/            backend functions, schema, server-only helpers
```

## Imports

Import through a path alias, never a relative path: `@/...` for `src/`, `@/convex/...` for `convex/`, `@/shared/...` for `shared/`. `no-restricted-imports` rejects `./` and `../` in all three trees and its message names the alias.

## Features

`src/features/<domain>/` holds everything one domain needs: pages, components, hooks, skeletons, queries, helpers and their tests. Name features with the domain terms in `GLOSSARY.md`, spelled `organisation`, not `organization`.

Features: `access`, `account`, `auth`, `check-in`, `communications`, `dev-mailbox`, `discount-codes`, `events`, `notifications`, `organisation`, `participants`, `printables`, `public-event`, `registration`, `tickets`, `waitlist`.

- Files inside a feature are flat. No `components/`, `hooks/` or `lib/` subfolders. The one exception is `printables/pdf/`, which holds the lazily loaded PDF code.
- No barrels. Do not add `index.ts` or `index.tsx` re-export files anywhere. Import from the file that defines the thing.
- Name files after what they export, with the domain in the name: `participants-table.tsx`, not `table.tsx` or `index.tsx`.
- A module about one domain stays in that domain's feature, even when another feature imports it: printables imports `features/participants/participant-columns.tsx` directly. Domain-neutral code (a generic dialog, table helper or formatter) used by two or more features moves to `src/components/`, `src/hooks/` or `src/lib/`.
- Tests sit beside the module they test: `participant-csv.test.ts` next to `participant-csv.ts`.

## Shared code in `src/`

Code goes in `src/components/`, `src/hooks/` or `src/lib/` only when it is domain-neutral and two or more features use it, or when it is app setup (`convex.ts`, `env.ts`, `router-context.ts`, `auth.tsx`). Code with one consumer moves into that feature.

Render text and rows with the kit, not raw elements. A `p`, `span` or `h1`–`h3` whose classes repeat a `Text` variant (`text-sm text-muted-foreground` is `muted`) becomes `<Text>` from `@/components/text`, with `as="span"` for inline text. A `div` with `flex items-center` becomes `<Row>` from `@/components/layout`, with its gap as `gap={n}`. `lectern/text-and-row-primitives` enforces both outside `src/components/ui/`; columns and centred boxes (`flex-col`, `justify-center`) stay as they are.

`src/components/` groups the shared kit by purpose: `ui/` (coss ui primitives from the `@coss` registry, adapted only where the lint rules require), `data-table/`, `csv-import/`, `forms/`, `shell/` (dashboard layout, sidebar, breadcrumbs), `public/` (public page chrome), `rich-text/`, `skeletons/`, `map/`.

## Routes

A route file holds `createFileRoute`, its loader and route config, and a component that reads params or search and renders a page from a feature, such as `features/printables/printables-page.tsx`. Pages take plain props and never import `Route`. `lectern/route-max-lines` keeps route files at or under 120 lines.

When the same Convex query is written in two or more places, define its options once and use them in both the loader and the component:

```ts
loader: ({ context }) => context.queryClient.query({ ...orgPageQuery, staleTime: "static" }),
```

Put query options used by one feature in that feature's `queries.ts` (`features/organisation/queries.ts`) and those used across features in `src/lib/convex-queries.ts` (`eventByIdQuery`, `currentUserQuery`, `organisationQuery`). Do not add a factory for a query written once.

## `shared/`

Server-free code imported by both `src/` and `convex/`: validators, limits, badge geometry, time zone helpers, notification event metadata. Flat, kebab-case file names.

- `src/` imports values only from `@/shared/*` and `@/convex/_generated/*`. Type-only imports from `convex/` are fine.
- `shared/` imports values only from `shared/` and from packages that run in the browser (`convex/values` is fine). It never imports values from `convex/server`, `node:*`, `@convex-dev/*`, `stripe`, `resend`, `src/`, or anything under `convex/`. Type-only imports from `convex/` are fine.
- `lectern/shared-module-purity` enforces both. If the linter rejects an import, split the server-free part into `shared/`.

## `convex/`

Single-file domains stay flat (`convex/events.ts`). Large domains get a folder: `convex/notifications/`, `convex/communications/`, `convex/checkouts/`, `convex/dev/`.

- Convex file names are camelCase. Hyphens are not allowed in Convex paths.
- Every folder segment is part of the function path: `convex/checkouts/lifecycle.ts` exports `internal.checkouts.lifecycle.complete`, and the CLI name is `checkouts/lifecycle:complete`. Never name a module `index.ts`, because it becomes `api.<folder>.index.<fn>`.
- String function names (`pnpm exec convex run dev/seed:seed`, scheduled job names in tests) are not typechecked. Grep for them when you move a module.
- Server-only helpers stay in `convex/lib/`, or in the domain folder when only that domain uses them.

## Lazy loading

`src/features/printables/pdf/` holds the modules only the PDF export uses. `pdf/badge-document.tsx` and `@react-pdf/*` are loaded only through `import()` in `pdf/generate-pdf.tsx`. Never import them statically. Modules the HTML preview also uses stay in `features/printables/`. `.fallowrc.json` lists `badge-document.tsx` as an entry for this reason.
