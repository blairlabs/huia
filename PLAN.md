# Public Organisation Page + Event Images Plan

## Context

- Add public branded organisation pages at `/$orgSlug` showing organisation details and published events in a card grid.
- Add an event representative image upload under event details.
- Display the event image on the public event page and on organisation event cards.
- Initial scan: app uses TanStack Router file routes; public event page already lives at `src/routes/$org/$event/index.tsx` and pulls data from `convex/events.ts:getPublic`.

## Approach

- Reuse the existing public org/event slug routing style and Convex storage upload patterns.
- Extend Convex event data with an optional image storage id and expose a public URL for published events.
- Extend organisation data with a public description field and expose it through public org queries.
- Build a new public route for `/$orgSlug` that renders org branding, description, and a responsive event card grid.

## Files to modify

- `convex/schema.ts`
- `convex/events.ts`
- `convex/organizations.ts`
- `src/routes/$org/index.tsx` (new)
- `src/routes/$org/$event/index.tsx`
- Event settings/details UI files (to confirm exact file after further scan)
- Organisation settings/branding UI files (to confirm exact file after further scan)

## Reuse

- `src/components/org-brand.tsx` for public org branding.
- `src/lib/use-public-event.ts` for the existing public event query hook pattern.
- `convex/lib/images.ts` and existing org branding upload mutations for validating storage uploads.
- Existing card and layout components under `src/components/ui` and `src/components/layout.tsx`.

## Steps

- [x] Confirm product requirements for org description editing and event image upload constraints.
- [x] Inspect existing upload components/mutations and settings forms in detail.
- [x] Add schema fields and Convex queries/mutations.
- [x] Add dashboard controls for org public description and event image upload.
- [x] Add public org page route with event card grid.
- [x] Update public event page to show the event image.
- [x] Verify routing interactions between `/$org` and `/$org/$event`.

## Product Decisions

- Organisation public description will be plain text for this iteration and edited from Organisation Settings.
- Event image upload will live in the Event Settings General/Details area.
- Event images can be uploaded, replaced, or removed.
- Event image upload accepts the same browser image types as existing image uploads and is capped at 4 MiB.
- Public organisation event cards show image, title, date, location, price, and a short plain-text excerpt where available.

## Verification

- Run typecheck/lint after implementation.
- Manually create/update an org description and event image in dashboard.
- Publish multiple events and confirm `/$orgSlug` only shows published events.
- Confirm `/$orgSlug/$eventSlug` displays the same event image.
