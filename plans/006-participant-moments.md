# 006 — Give the participant's key moments an entrance (checked in, payment confirmed, waitlist joined)

- **Status**: DONE
- **Commit**: c28c642
- **Severity**: LOW (additive — the main "feel alive" plan)
- **Category**: Missed opportunities
- **Depends on**: 001 (the `ease-out` utility)
- **Estimated scope**: 3 files, small markup + class edits

## Problem

Three rare moments on participant pages change in a single frame. These are high-emotion events that a participant sees perhaps once per event. That is where the motion budget belongs; the admin dashboard should stay crisp.

1. **Ticket → Checked in.** The ticket page updates live when staff scan it at the door. The QR code vanishes and a badge appears in the same frame, while the participant is holding their phone up.

   ```tsx
   // src/features/tickets/ticket-page.tsx:145-152 — current
   {
     isCheckedIn ? (
       <Badge variant="success">Checked in</Badge>
     ) : (
       <Stack gap={3} className="items-center">
         <RollingTicketQr accessToken={token} />
         <Text variant="caption">Show this QR code at the door to check in.</Text>
       </Stack>
     );
   }
   ```

2. **Payment pending → registered.** The paid-checkout result page polls. "Payment received / Finalising your ticket..." hard-cuts to "You're registered!".

   ```tsx
   // src/features/registration/registration-success-page.tsx:188-195 — current
   <Stack gap={6} className="items-center text-center">
     <PaymentStatusContent
       state={state}
       accessToken={accessToken}
       onBack={() => navigate({ to: "/events/$event", params: { event } })}
     />
   </Stack>
   ```

3. **Waitlist form → "Thanks, {name}."**

   ```tsx
   // src/features/public-event/waitlist-form.tsx:58-63 — current
   {joinedName ? (
     <Stack gap={2}>
       <Text className="font-medium">Thanks, {joinedName}.</Text>
       <Text variant="muted">{confirmationText?.trim() || DEFAULT_CONFIRMATION}</Text>
     </Stack>
   ) : (
   ```

## Target

Entrances only. The previous state leaves instantly; exit animations here would only delay the good news. No height animation.

| Moment             | Entrance                                                                                                                                                                                                                                                                                          | Reduced motion                                                                                                 |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Checked in badge   | Wrapper `<span>`: `starting:opacity-0 starting:scale-95 transition-[opacity,scale] duration-250 ease-out`, and the `Badge` itself gets `animate-toast-success-odd` (the existing success pop: scale 1 → 1.025 → 0.99 → 1, 320ms, `cubic-bezier(0.5, 1, 0.89, 1)`, defined at `src/styles.css:62`) | `motion-reduce:starting:scale-100` on the wrapper, `motion-reduce:animate-none` on the badge → 250ms fade only |
| Payment state swap | Keyed wrapper: `starting:opacity-0 starting:translate-y-2 transition-[opacity,translate] duration-300 ease-out`                                                                                                                                                                                   | `motion-reduce:starting:translate-y-0` → fade only                                                             |
| Waitlist thanks    | `starting:opacity-0 starting:translate-y-1 transition-[opacity,translate] duration-250 ease-out`                                                                                                                                                                                                  | `motion-reduce:starting:translate-y-0` → fade only                                                             |

`starting:` is Tailwind v4's `@starting-style` variant: it animates on mount with no JavaScript, and a transition (not a keyframe) can be interrupted.

## Repo conventions to follow

- The success pop already exists as `--animate-toast-success-odd` in `src/styles.css:62` and is used by `src/components/ui/toast.tsx`. Reuse it; don't add a new keyframe.
- Layout primitives are `Stack`/`Row` from the repo with a `className` prop. Keep using them.
- No comments in TSX.

## Steps

1. `src/features/tickets/ticket-page.tsx:146`: replace `<Badge variant="success">Checked in</Badge>` with:
   ```tsx
   <span className="inline-flex transition-[opacity,scale] duration-250 ease-out starting:scale-95 starting:opacity-0 motion-reduce:starting:scale-100">
     <Badge variant="success" className="animate-toast-success-odd motion-reduce:animate-none">
       Checked in
     </Badge>
   </span>
   ```
   If `Badge` doesn't accept `className`, STOP and report.
2. `src/features/registration/registration-success-page.tsx:188-195`: put the keyed transition on a wrapper inside the existing `Stack`, so a new state remounts and plays its entrance:
   ```tsx
   <Stack gap={6} className="items-center text-center">
     <Stack
       key={state}
       gap={6}
       className="items-center transition-[opacity,translate] duration-300 ease-out starting:translate-y-2 starting:opacity-0 motion-reduce:starting:translate-y-0"
     >
       <PaymentStatusContent
         state={state}
         accessToken={accessToken}
         onBack={() => navigate({ to: "/events/$event", params: { event } })}
       />
     </Stack>
   </Stack>
   ```
   The inner `Stack` needs the same `gap={6}` and `items-center` so the layout stays unchanged.
3. `src/features/public-event/waitlist-form.tsx:59`: change `<Stack gap={2}>` to
   `<Stack gap={2} className="transition-[opacity,translate] duration-250 ease-out starting:translate-y-1 starting:opacity-0 motion-reduce:starting:translate-y-0">`.

## Boundaries

- Do NOT animate the QR code itself, including its rolling refresh. A scanner could read a frame mid-crossfade, so the code must swap in a single frame.
- Do NOT add exit animations or animate card height.
- Do NOT touch the admin check-in page (`src/features/check-in/`). It's high-frequency staff UI and must stay instant.
- If any quoted line doesn't match (drift since c28c642), STOP and report.

## Verification

- **Mechanical**: `pnpm check:changed` passes.
- **Feel check** (the `test-lectern` skill covers these flows; reuse the user's dev server):
  - Open a ticket at `/t/<token>` on one tab and check that participant in from the admin check-in page on another. The badge should fade and grow in, then give one small pop. It should feel like a moment, not a bounce-fest. Reload the page: the entrance plays again, which is acceptable at this frequency.
  - Complete a paid checkout. When "Finalising…" turns to "You're registered!", the new content rises 8px and fades in over 300ms.
  - Join a waitlist. The thanks text rises 4px and fades in.
  - DevTools Animations at 10%: no element starts from scale 0, and nothing animates height.
  - Emulate `prefers-reduced-motion: reduce`. All three fade only, with no movement and no pop.
- **Done when**: all three moments have the entrances above, and their reduced-motion versions fade only.
