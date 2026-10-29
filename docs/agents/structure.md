# File Structure

Where code lives, and how to decide when you add or move a file.

## Top level

```
src/
  routes/          URL tree: route config, loader, and a page component
  features/        one folder per domain
  components/      UI used by two or more features, plus ui/ (shadcn)
  hooks/           hooks used by two or more features
  lib/             app setup and primitives used by two or more features
shared/            server-free code imported by both src/ and convex/
convex/            backend functions, schema, server-only helpers
```

## Features

`src/features/<domain>/` holds everything one domain needs: pages, components, hooks, skeletons, queries, helpers and their tests. Name features with the domain terms in `CONTEXT.md`, spelled `organisation`, not `organization`.

Features: `access`, `account`, `auth`, `check-in`, `communications`, `dev-mailbox`, `discount-codes`, `events`, `notifications`, `organisation`, `participants`, `printables`, `public-event`, `registration`, `tickets`, `waitlist`.

- Files inside a feature are flat. No `components/`, `hooks/` or `lib/` subfolders. The one exception is `printables/pdf/`, which holds the lazily loaded PDF code.
- No barrels. Do not add `index.ts` or `index.tsx` re-export files anywhere. Import from the file that defines the thing.
- Name files after what they export, with the domain in the name: `participants-table.tsx`, not `table.tsx` or `index.tsx`.
- A feature may import from another feature's file when it needs one thing from it (printables uses participants' columns). If two features need the same thing, move it to `src/components/`, `src/hooks/` or `src/lib/`.
- Tests sit beside the module they test: `participant-csv.test.ts` next to `participant-csv.ts`.

## Shared code in `src/`

Code goes in `src/components/`, `src/hooks/` or `src/lib/` only when two or more features use it, or when it is app setup (`convex.ts`, `env.ts`, `router-context.ts`, `auth.tsx`). Code with one consumer moves into that feature.

`src/components/` groups the shared kit by purpose: `ui/` (shadcn, never edited by hand), `data-table/`, `csv-import/`, `forms/`, `shell/` (dashboard layout, sidebar, breadcrumbs), `rich-text/`, `skeletons/`, `map/`.

## Routes

A route file holds `createFileRoute`, its loader, and a component that renders a page from a feature. Keep it under 120 lines. Above that, move the page body into the feature.

When a loader and a component run the same Convex query, define the query options once in the feature's `queries.ts` and use them in both:

```ts
loader: ({ context, params }) =>
  context.queryClient.query({ ...eventQuery(params.event), staleTime: "static" }),
```

Add `queries.ts` only when the same query is written in two or more places.

## `shared/`

Server-free code imported by both `src/` and `convex/`: validators, limits, badge geometry, time zone helpers, notification event metadata. Flat, kebab-case file names.

- `src/` imports values only from `@/shared/*` and `@/convex/_generated/*`. Type-only imports from `convex/` are fine.
- `shared/` imports values only from `shared/` and from packages that run in the browser. It never imports `convex/server`, `node:*`, or anything under `convex/` except types from `convex/_generated/dataModel`.
- `lectern/shared-module-purity` enforces both. If the linter rejects an import, split the server-free part into `shared/`.

## `convex/`

Single-file domains stay flat (`convex/events.ts`). Large domains get a folder: `convex/notifications/`, `convex/communications/`, `convex/checkouts/`, `convex/dev/`.

- Convex file names are camelCase. Hyphens are not allowed in Convex paths.
- Every folder segment is part of the function path: `convex/checkouts/lifecycle.ts` exports `internal.checkouts.lifecycle.complete`. Never name a module `index.ts`, because it becomes `api.<folder>.index.<fn>`.
- Server-only helpers stay in `convex/lib/`, or in the domain folder when only that domain uses them.

## Lazy loading

`src/features/printables/pdf/badge-document.tsx` and `@react-pdf/*` are loaded only through `import()` in `generate-pdf.tsx`. Never import them statically. `.fallowrc.json` lists `badge-document.tsx` as an entry for this reason.
