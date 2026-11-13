# 004 — Stop the dashboard splash flashing on fast loads

- **Status**: DONE
- **Commit**: c28c642
- **Severity**: MEDIUM
- **Category**: Missed opportunities (preventing a jarring change)
- **Depends on**: 001 (the `ease-out` utility)
- **Estimated scope**: 1 file, 1 line

## Problem

While auth and the current user load, the dashboard renders a full-screen splash (brand and spinner). It appears in the first frame. On a fast load it flashes for a frame or two and then cuts to the shell.

```tsx
// src/components/splash.tsx:4-11 — current
export function Splash() {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-6">
      <Brand to="/" />
      <Spinner className="size-5" />
    </div>
  );
}
```

It is returned from `src/routes/dashboard/route.tsx:21` (`if (!convexAuth.isAuthenticated) return <Splash />;`) and `:31` (`if (!user || isAdmin === undefined) return <Splash />;`).

## Target

The splash stays invisible for its first 300ms and then fades in over 200ms with the strong ease-out. Loads under 300ms never show it. It uses opacity only, so reduced motion needs no special case.

```tsx
<div className="flex min-h-svh flex-col items-center justify-center gap-6 transition-opacity delay-300 duration-200 ease-out starting:opacity-0">
```

`starting:` is Tailwind v4's `@starting-style` variant, so the fade runs on first render with no JavaScript.

## Steps

1. In `src/components/splash.tsx:6`, replace the className with the one in **Target**.

## Boundaries

- Do NOT restructure `src/routes/dashboard/route.tsx` (merging the two splash returns is out of scope).
- Do NOT touch `Spinner` or `Brand`.
- If line 6 doesn't match (drift since c28c642), STOP and report.

## Verification

- **Mechanical**: `pnpm check:changed` passes.
- **Feel check**:
  - Hard-reload `/dashboard` on a fast connection. You should go straight to the shell with no splash flash.
  - DevTools > Network > "Slow 4G", then hard-reload. A blank page for about 300ms, then the brand and spinner fade in. They should not pop.
  - Check that the reveal doesn't restart visibly when the first splash (`route.tsx:21`) hands over to the second (`route.tsx:31`). If it does (blank, fade, blank, fade), report it rather than fixing it: the fix needs the two splash returns merged.
- **Done when**: fast loads show no splash, and slow loads show it fading in after 300ms.
