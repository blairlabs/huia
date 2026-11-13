# State machines

Implicit state is modelled as a small explicit machine: a typed state union, a pure
transition, and one place that writes the fields.

## Shape

Use the shared vocabulary in `shared/state-machine.ts`.

- State unions discriminate on `kind` and carry only what the state needs.
- Events discriminate on `type` and are kebab-case domain facts: what happened or
  what was found, such as `dispatch-started`, `send-failed` or `camera-unsupported`.
  An admin action is the fact that it was requested: `send-requested`,
  `check-in-requested`.
- A transition returns `TransitionResult<State, Fields, Effect, Reason>`:
  - `applied` carries the next `state`, the persisted `fields`, and any `effects`;
  - `ignored` means the event was already handled or does not apply;
  - `rejected` carries a `reason` for the caller to surface. A Convex applier
    commits through `commitTransition` (`convex/lib/commitTransition.ts`), which
    throws it as a `ConvexError` and never downgrades it to `ignored`. The one
    exception is a rejection whose state must persist: a wrong verification code
    counts an attempt, so `applyEmailVerificationEvent` writes the state and
    returns the reason, because a throw would roll the count back.
- Effects are commands named in camelCase, such as `releaseSeat` or `startDispatch`.
- Keep guards that need the database or an argument check in the applier. The
  transition itself never throws.
- Derive state from the stored document with `deriveXState(doc, now)`; never infer it
  at the call site.
- Keep side effects out of the transition. Return them as `effects` and run them in
  one applier beside the mutation.

`shared/status-machine.ts` covers the narrower case of a monotonic status: a
`Record<Status, Partial<Record<Event, Status>>>` table plus `next` and `isTerminal`.
Use it for delivery-style lifecycles; do not build a second table by hand.

## Naming

- `deriveXState` — stored document to state union.
- `transitionX` — state plus event to `TransitionResult`.
- `xFields` — state to the persisted columns. Notification verification writes
  `emailVerificationFields(state)` rather than carrying `fields` on the result, and
  a document inserted or replaced whole takes `xFields(initialXState(...))` or
  `xFields(transition.state)` directly instead of going through `applyXEvent`.
- `initialXState` — the starting state.
- `applyXEvent` — the one Convex mutation helper that writes `fields` and runs
  `effects`.

## When not to use it

- A result kind that is itself domain language, such as `already-checked-in` or
  `already-active`, stays on the domain type. Wrapping it in `applied`/`ignored`
  loses the distinction the caller needs.
- Image slots (`useImageSlot`), CSV export and bulk badge export share the Exclusive
  task machine: one named task at a time, then idle.
- A field state built from independent flags (`editing`, `submitted`, `error`;
  `dirty`, `version`) stays a record rather than a union of every combination. It
  still returns `AppliedTransition` for its save effect.
- Client reducers that only ever return the next state stay plain reducers. The
  shared result type exists for machines that have fields, effects, or a rejection
  to report.
- A sweep decision with no event (Upload staging) is a policy function,
  `uploadSweepAction(state, retention)`, applied by the sweep that calls it.
- A from/to status table with no event (the Event lifecycle) stays a table, read
  through `eventStatusTransition(from, to)`. The `status-machine` helper is for
  event-driven status, not target-driven status.

## Current machines

| Machine                     | Module                                                  |
| --------------------------- | ------------------------------------------------------- |
| Checkout                    | `convex/checkouts/state.ts`                             |
| Campaign dispatch           | `convex/communications/campaignState.ts`                |
| Email delivery              | `shared/delivery-status.ts`                             |
| Dev outbox                  | `convex/dev/outbox.ts`                                  |
| Waitlist notification       | `convex/waitlist.ts`                                    |
| Notification verification   | `shared/notification-verification.ts`                   |
| Notification delivery       | `shared/notification-delivery.ts`                       |
| Notification email delivery | `convex/notifications/emailDelivery.ts`                 |
| Discount code validity      | `shared/discount-codes.ts`                              |
| Event lifecycle             | `shared/event-status.ts`                                |
| Event status editor         | `src/features/events/event-status.ts`                   |
| Public event availability   | `src/features/public-event/public-event.ts`             |
| Upload staging              | `convex/uploads.ts`                                     |
| Ticket check-in             | `convex/lib/checkIn.ts`                                 |
| Membership                  | `convex/lib/memberships.ts`                             |
| Payment result              | `src/features/registration/payment-result.ts`           |
| Checkout attempt            | `src/features/registration/checkout-attempt-machine.ts` |
| Waitlist form               | `src/features/public-event/waitlist-form.tsx`           |
| Rolling QR                  | `src/features/tickets/rolling-qr.ts`                    |
| Auth session                | `src/features/auth/session-state.ts`                    |
| CSV import                  | `src/components/csv-import/csv-import-state.ts`         |
| Upload widget               | `src/components/ui/upload.tsx`                          |
| Scanner                     | `src/features/check-in/scanner-state.ts`                |
| Auto-save                   | `src/components/settings/auto-save.tsx`                 |
| Form sync                   | `src/hooks/use-synced-form.ts`                          |
| Badge print                 | `src/features/printables/use-badge-print.ts`            |
| Participant field           | `shared/participant-field-state.ts`                     |
| Exclusive task              | `src/hooks/use-exclusive-task.ts`                       |
| Place search                | `src/features/events/place-search-state.ts`             |
| Commit-on-blur field        | `src/components/settings/auto-save-field-state.ts`      |
| Debounced save field        | `src/components/settings/auto-save-field-state.ts`      |
