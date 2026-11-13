# Animation plans

Produced by the `improve-animations` audit at commit `c28c642`. The audit had three phases: finding animation opportunities, reviewing existing motion, then vetting and writing these plans. Each plan is self-contained: an executor needs no other context.

| #   | Plan                                                                                  | Severity         | Depends on | Status |
| --- | ------------------------------------------------------------------------------------- | ---------------- | ---------- | ------ |
| 001 | [Shared easing tokens](001-motion-tokens.md)                                          | LOW (foundation) | —          | DONE   |
| 002 | [Stop sidebar animating on Cmd/Ctrl+B and nav expand](002-sidebar-snap.md)            | HIGH             | —          | DONE   |
| 003 | [Overlay easing + reduced motion](003-overlay-easing-and-reduced-motion.md)           | MEDIUM           | 001        | DONE   |
| 004 | [Splash delayed reveal](004-splash-delayed-reveal.md)                                 | MEDIUM           | 001        | DONE   |
| 005 | [Skeleton reduced motion; progress/meter transitions](005-skeleton-and-progress.md)   | MEDIUM           | —          | DONE   |
| 006 | [Participant moments: checked in, registered, waitlisted](006-participant-moments.md) | LOW (additive)   | 001        | DONE   |
| 007 | [Toast timing onto token](007-toast-timing.md)                                        | LOW              | 001        | DONE   |

## Execution order

1. **001** first. It's tiny, and 003, 004, 006 and 007 rely on its `ease-out` / `ease-drawer` utilities and the `--ease-out` variable.
2. **002** (independent, highest severity).
3. **003**, **005** (independent of each other).
4. **004**, **006**, **007**.

002 and 005 have no dependencies and can run in parallel with 001.

## Already right (don't change)

- Menus and selects don't animate open. That's correct for surfaces admins open 100+ times a day.
- Popover, tooltip and autocomplete scale from `var(--transform-origin)` starting at `scale-98`. Nothing uses `scale(0)` or `ease-in`.
- Tooltips after the first appear instantly (`data-instant:duration-0`).
- Toasts use transitions, so the stack can be interrupted. The success/error keyframes are deliberate one-shot feedback.
- Tabs and segmented-control indicators have `motion-reduce:transition-none`.
- Every hover effect is colour-only and is already gated by Tailwind v4's `hover:` media query.
- Check-in search results, the ticket QR refresh, dashboard route changes and data tables have no motion. They're high-frequency or functional, so that's correct.

## Considered, not planned

Low leverage, or more than an animation change:

- **Dashboard skeleton flash on first visit to each route.** Admin routes have no `loader`, so hover-preload warms no data. The real fix is route loaders that prefetch with `context.queryClient` (see AGENTS.md); that's a data-loading change rather than a motion one.
- **`FallbackAvatar` hover shader** (`src/components/fallback-avatar.tsx:286-287`): it runs on any pointer type and on dense tables. Gate it to `pointerType === "mouse"` and turn it off in the access table and sidebar. Also cache the uniform locations instead of looking them up every frame (`:210-216`).
- **dnd-kit sortables** (`src/features/printables/sponsor-logos.tsx`, `badge-line-card.tsx`): the default `250ms ease` uses `CSS.Transform` and ignores reduced motion. Use 150ms `cubic-bezier(0.23, 1, 0.32, 1)` with `CSS.Translate`.
- **Bulk-actions bar** (`src/components/data-table/bulk-actions-bar.tsx`): it pushes the table down when it appears. That's a layout problem, not a motion one.
- **Dead `transition-[scale,opacity]` on autocomplete** (`src/components/ui/autocomplete.tsx:118`): it never runs.
- **Switch**: the track transition is 200ms and the thumb's is 150ms. The thumb classes are also duplicated in `menu.tsx`.
- **Hand-rolled spinner** (`registration-success-page.tsx:124`) and **`animate-pulse` QR placeholder** (`ticket-page.tsx:74`). Both are consistency fixes: use the shared `Spinner` and `Skeleton`.
