# 003 — Strong curves and reduced-motion for Dialog, AlertDialog and Sheet

- **Status**: DONE
- **Commit**: c28c642
- **Severity**: MEDIUM
- **Category**: Easing & duration / Accessibility
- **Depends on**: 001 (provides the `ease-out` and `ease-drawer` utilities)
- **Estimated scope**: 3 files, class-string edits only

## Problem

1. **Weak, symmetric easing on overlays.** Popups use `ease-in-out` (Tailwind v4 default `cubic-bezier(0.4, 0, 0.2, 1)`). That curve starts slowly, so entrances feel soft. Entering and exiting UI should use a strong ease-out. Drawers should use the drawer curve.

   ```tsx
   // src/components/ui/dialog.tsx:80 and src/components/ui/alert-dialog.tsx:67 — current (excerpt)
   "... shadow-lg/5 outline-none transition-[scale,opacity,translate] duration-200 ease-in-out will-change-transform ...";
   // src/components/ui/sheet.tsx:88 — current (excerpt)
   "... shadow-lg/5 transition-[opacity,translate] duration-200 ease-in-out will-change-transform ...";
   ```

2. **`transition-all` on backdrops** where only opacity changes, over a `backdrop-blur-sm` layer:

   ```tsx
   // src/components/ui/dialog.tsx:33, src/components/ui/alert-dialog.tsx:25, src/components/ui/sheet.tsx:31 — current
   "fixed inset-0 z-50 bg-black/32 backdrop-blur-sm transition-all duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0 supports-[-webkit-touch-callout:none]:absolute",
   ```

3. **Missing reduced-motion handling.** `dialog.tsx:80/82` already does it correctly (`motion-reduce:transition-opacity`, `motion-safe:` on the scale/translate states). Its sibling `alert-dialog.tsx:67/69` and `sheet.tsx:88-96` move with no `prefers-reduced-motion` path:

   ```tsx
   // src/components/ui/alert-dialog.tsx:67 (excerpt) — current
   "... sm:data-ending-style:scale-98 sm:data-starting-style:scale-98 ..."
   // src/components/ui/alert-dialog.tsx:69 — current
   "max-sm:max-w-none max-sm:origin-bottom max-sm:rounded-none max-sm:border-x-0 max-sm:border-t max-sm:border-b-0 max-sm:data-ending-style:translate-y-4 max-sm:data-starting-style:translate-y-4 max-sm:before:hidden max-sm:before:rounded-none",
   // src/components/ui/sheet.tsx:90-96 — current
   "row-start-2 border-t data-ending-style:translate-y-8 data-starting-style:translate-y-8",
   "border-b data-ending-style:-translate-y-8 data-starting-style:-translate-y-8",
   "w-[calc(100%-(--spacing(12)))] max-w-md border-e data-ending-style:-translate-x-8 data-starting-style:-translate-x-8",
   "col-start-2 w-[calc(100%-(--spacing(12)))] max-w-md border-s data-ending-style:translate-x-8 data-starting-style:translate-x-8",
   ```

The mobile sidebar renders through `SheetPopup` (`src/components/ui/sidebar.tsx:197`), so it inherits the sheet fixes.

## Target

| Element                    | Transition                                                                                                          |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Dialog / AlertDialog popup | `transition-[scale,opacity,translate] duration-200 ease-out` (strong `cubic-bezier(0.23, 1, 0.32, 1)` via plan 001) |
| Sheet popup                | `transition-[opacity,translate] duration-250 ease-drawer` (`cubic-bezier(0.32, 0.72, 0, 1)`)                        |
| All three backdrops        | `transition-opacity duration-200`                                                                                   |
| Reduced motion             | movement dropped (no scale/translate), opacity fade kept                                                            |

Modals keep `origin-center` (correct — modals are exempt from trigger origin).

## Repo conventions to follow

- Exemplar for reduced motion: `src/components/ui/dialog.tsx:80` and `:82` — `motion-reduce:transition-opacity` on the popup, `motion-safe:` prefix on every `data-*-style:scale-*` / `translate-*` class.

## Steps

1. `dialog.tsx:33`, `alert-dialog.tsx:25`, `sheet.tsx:31`: replace `transition-all duration-200` with `transition-opacity duration-200`.
2. `dialog.tsx:80`: replace `duration-200 ease-in-out` with `duration-200 ease-out`.
3. `alert-dialog.tsx:67`:
   - replace `duration-200 ease-in-out` with `duration-200 ease-out`;
   - add `motion-reduce:transition-opacity` right after `data-starting-style:opacity-0`;
   - replace `sm:data-ending-style:scale-98 sm:data-starting-style:scale-98` with `motion-safe:sm:data-ending-style:scale-98 motion-safe:sm:data-starting-style:scale-98`.
4. `alert-dialog.tsx:69`: replace `max-sm:data-ending-style:translate-y-4 max-sm:data-starting-style:translate-y-4` with `motion-safe:max-sm:data-ending-style:translate-y-4 motion-safe:max-sm:data-starting-style:translate-y-4`.
5. `sheet.tsx:88`:
   - replace `duration-200 ease-in-out` with `duration-250 ease-drawer`;
   - add `motion-reduce:transition-opacity` after `data-starting-style:opacity-0`.
6. `sheet.tsx:90`, `:92`, `:94`, `:96`: prefix each `data-ending-style:…translate…` and `data-starting-style:…translate…` class with `motion-safe:`. Example: `motion-safe:data-ending-style:translate-y-8 motion-safe:data-starting-style:translate-y-8`.

## Boundaries

- Do NOT change durations other than the sheet (200 → 250ms).
- Do NOT touch popover, tooltip, menu, select or autocomplete.
- Do NOT add exit/entry asymmetry; Base UI uses one transition for both phases here, and that's fine for an overlay.
- If any quoted line doesn't match (drift since c28c642), STOP and report.

## Verification

- **Mechanical**: `pnpm check:changed` passes. `grep -n "ease-in-out\|transition-all" src/components/ui/{dialog,alert-dialog,sheet}.tsx` returns nothing.
- **Feel check** (reuse the user's dev server):
  - Open a form dialog (e.g. create discount) and a confirm dialog (row delete). The popup arrives quickly and settles gently, with no slow first frames. In DevTools > Animations at 10%, the scale should cover most of its distance in the first third.
  - Open the mobile sidebar at a phone width. It glides in with an iOS-like deceleration and should not look floaty.
  - Rendering panel > emulate `prefers-reduced-motion: reduce`. Dialogs, alert dialogs and sheets fade only, with no scale or slide.
- **Done when**: all three primitives use the target classes and match the reduced-motion behaviour of `dialog.tsx`.
