# 007 — Bring the toast stack transition inside budget and onto the token

- **Status**: DONE
- **Commit**: c28c642
- **Severity**: LOW
- **Category**: Easing & duration / Cohesion
- **Depends on**: 001 (`--ease-out` must exist as a CSS custom property)
- **Estimated scope**: 1 file, 1 arbitrary-property edit

## Problem

Toast enter/exit/stacking moves over 500ms on a hand-typed curve that nearly matches the standard strong ease-out:

```tsx
// src/components/ui/toast.tsx:102 (excerpt) — current
[transition:transform_.5s_cubic-bezier(.22,1,.36,1),opacity_.5s,height_.15s,background-color_.5s]
```

500ms is over the UI budget. Toasts are a system response and should arrive faster (400ms is the reference). The opacity and background-color parts fall back to the default curve.

Toasts are otherwise well built: transitions keep the stack interruptible, the success/error keyframes use the separate `scale`/`translate` properties so they don't fight `transform`, and the `height .15s` stacking is Base UI's own pattern. Leave those alone.

## Target

```
[transition:transform_.4s_var(--ease-out),opacity_.4s_var(--ease-out),height_.15s,background-color_.4s]
```

## Steps

1. In `src/components/ui/toast.tsx:102`, replace exactly `[transition:transform_.5s_cubic-bezier(.22,1,.36,1),opacity_.5s,height_.15s,background-color_.5s]` with the **Target** string. Change nothing else on the line.

## Boundaries

- Do NOT touch the toast keyframes in `src/styles.css` or the success/error animation classes in `toast.tsx`.
- If the string isn't found (drift since c28c642), STOP and report.

## Verification

- **Mechanical**: `pnpm check:changed` passes. In the browser, inspect a toast's computed `transition` and confirm it resolves `var(--ease-out)` to `cubic-bezier(0.23, 1, 0.32, 1)`. If the variable is empty, plan 001 hasn't landed: STOP.
- **Feel check**: fire 4–5 toasts quickly (for example, save a settings form repeatedly). New toasts slide in faster, the stack re-settles smoothly mid-flight, and nothing restarts from zero. Swipe-dismiss one: it leaves promptly.
- **Done when**: the toast transition uses 400ms and `var(--ease-out)`.
