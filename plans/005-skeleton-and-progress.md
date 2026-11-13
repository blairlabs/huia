# 005 — Reduced-motion for the skeleton shimmer; no `transition-all` on progress and meter

- **Status**: DONE
- **Commit**: c28c642
- **Severity**: MEDIUM
- **Category**: Accessibility / Performance
- **Estimated scope**: 3 files, class-string edits only

## Problem

1. The skeleton shimmer is an infinite animation with no reduced-motion path. It runs on every loading row of every dashboard page.

   ```tsx
   // src/components/ui/skeleton.tsx:8 — current
   "animate-skeleton rounded-sm [--skeleton-highlight:--alpha(var(--color-white)/64%)] [background:linear-gradient(120deg,transparent_40%,var(--skeleton-highlight),transparent_60%)_var(--color-muted)_0_0/200%_100%_fixed] dark:[--skeleton-highlight:--alpha(var(--color-white)/4%)]",
   ```

   `--animate-skeleton: skeleton 2s -1s infinite linear;` (`src/styles.css:56`). Linear and 2s are right for constant motion, so keep them.

2. Progress and meter indicators use `transition-all duration-500` with the default curve. Base UI sizes the indicator with an inline `width`, so the bar animates width (expected), but `all` also animates anything else that changes, and 500ms lags behind real progress. Used by `src/components/csv-import/csv-import-progress.tsx` and `src/routes/dashboard/events/$event/index.tsx`.

   ```tsx
   // src/components/ui/progress.tsx:61 and src/components/ui/meter.tsx:57 — current
   className={cn("bg-primary transition-all duration-500", className)}
   ```

## Target

- Skeleton: `motion-reduce:animate-none`. Under reduced motion it shows the static muted gradient.
- Progress and meter: `transition-[width] duration-300 ease-out` (strong ease-out once plan 001 lands; the code works either way), plus `motion-reduce:transition-none`.

## Steps

1. `src/components/ui/skeleton.tsx:8`: insert `motion-reduce:animate-none` right after `animate-skeleton`.
2. `src/components/ui/progress.tsx:61`: change to `className={cn("bg-primary transition-[width] duration-300 ease-out motion-reduce:transition-none", className)}`.
3. `src/components/ui/meter.tsx:57`: same change as step 2.

## Boundaries

- Do NOT rewrite the shimmer to a transform-based pseudo-element. That's a possible follow-up; it is out of scope here.
- Do NOT touch the skeleton keyframes in `src/styles.css`.
- If any quoted line doesn't match (drift since c28c642), STOP and report.

## Verification

- **Mechanical**: `pnpm check:changed` passes.
- **Feel check**:
  - Run a CSV import and watch the progress bar. It should follow the real progress closely, landing about 300ms after each update instead of drifting for half a second.
  - On the event overview, the meter fills smoothly on load.
  - Emulate `prefers-reduced-motion: reduce` and load a dashboard page: skeletons are static and the bars jump to their values.
- **Done when**: no `transition-all` in `progress.tsx`/`meter.tsx`, and the skeleton has `motion-reduce:animate-none`.
