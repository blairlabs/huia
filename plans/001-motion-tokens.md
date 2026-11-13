# 001 — Add shared easing tokens to the Tailwind theme

- **Status**: DONE
- **Commit**: c28c642
- **Severity**: LOW (foundation — plans 003, 004, 006 and 007 depend on it)
- **Category**: Cohesion & tokens
- **Estimated scope**: 1 file, ~6 lines

## Problem

`src/styles.css` has no easing tokens. The UI primitives mix five timing sources:

- Tailwind's default transition curve, `cubic-bezier(0.4, 0, 0.2, 1)` (every bare `transition-*` class)
- `ease-in-out` (Tailwind v4 default: `cubic-bezier(0.4, 0, 0.2, 1)`) — `src/components/ui/dialog.tsx:80`, `src/components/ui/alert-dialog.tsx:67`, `src/components/ui/sheet.tsx:88`
- `ease-linear` — `src/components/ui/sidebar.tsx:228`, `:239`, `:299`, `:417`
- bare `ease` — the switch thumb
- a hand-typed toast curve `cubic-bezier(.22,1,.36,1)` — `src/components/ui/toast.tsx:102`

These built-in curves are weak: enter/exit motion starts slowly and feels soft. There is no single place to tune the product's motion.

Current `@theme inline` block in `src/styles.css` starts at line 7 and contains the existing animation token at line 56:

```css
/* src/styles.css:56 — current */
--animate-skeleton: skeleton 2s -1s infinite linear;
```

## Target

A new, separate (non-`inline`) `@theme` block directly after the existing `@theme inline { … }` block in `src/styles.css`:

```css
@theme {
  --ease-out: cubic-bezier(0.23, 1, 0.32, 1);
  --ease-in-out: cubic-bezier(0.77, 0, 0.175, 1);
  --ease-drawer: cubic-bezier(0.32, 0.72, 0, 1);
  --default-transition-timing-function: var(--ease-out);
}
```

Effects:

- Tailwind's `ease-out` and `ease-in-out` utilities now use the strong curves.
- A new `ease-drawer` utility exists.
- Every bare `transition-*` class (colours, shadows, scale) now uses the strong ease-out instead of `cubic-bezier(0.4, 0, 0.2, 1)`.

Use a non-`inline` `@theme` block so the tokens are emitted as real CSS custom properties, which `var(--ease-out)` in arbitrary values (plan 007) can reference.

## Repo conventions to follow

- Theme tokens live in `src/styles.css` `@theme` blocks (see `--animate-skeleton` at `src/styles.css:56` and the toast animations at `:62-65`).
- No comments in CSS beyond a short label (AGENTS.md bans explanatory comments).

## Steps

1. In `src/styles.css`, find the closing `}` of the `@theme inline {` block that begins at line 7 (it closes after the toast keyframes, around line 128). Immediately after it, insert the `@theme { … }` block from **Target** exactly.
2. Do not change any other line.

## Boundaries

- Do NOT edit any component file. Other plans swap component classes onto these tokens.
- Do NOT add `--duration-*` tokens; Tailwind's `duration-*` scale is enough.
- If the `@theme inline` block's structure differs from the description above (drift since c28c642), STOP and report.

## Verification

- **Mechanical**: `pnpm check:changed` passes. Run `pnpm build` and confirm the built CSS contains `--ease-out:cubic-bezier(.23,1,.32,1)` (or the unminified equivalent) and `--ease-drawer`.
- **Feel check**: run the app (reuse the user's running dev server; do not start a second one). Hover buttons and sidebar items: colour changes should feel a touch snappier, not different in kind. Open a popover (e.g. a date picker) and confirm it still scales in from its trigger.
- **Done when**: the four tokens exist in `src/styles.css`, and `getComputedStyle(document.documentElement).getPropertyValue('--ease-out')` returns `cubic-bezier(0.23, 1, 0.32, 1)` in the browser console.
