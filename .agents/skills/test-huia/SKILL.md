---
name: test-huia
description: "Drive the Huia app end to end against a local dev server: sign in as the seeded admin or as a person with no access, then exercise registration, waitlist, paid checkout, discount codes, campaigns, check-in and the dev mailbox, and reset the data between scenarios. Use when asked to test, reproduce, verify or screenshot a Huia flow in the running app, or to check that a change works end to end."
---

# Testing Huia

Check a change in the running app, not just the tests.

## Start

1. Run `pnpm dev` from the repo root and leave it running. It starts the app, a local Convex backend, the auth issuer and the Stripe emulator.
2. Read the real ports from `.dev-ports.json` (gitignored) instead of assuming: `app` starts at 3000, `auth` at 4100, `stripe` at 4200, and each moves to the next free port. `pnpm dev` also prints the URLs, including `/dev/mailbox`.
3. The first start seeds itself, and seeding downloads the Convex backend, so it needs network. If it failed, run `pnpm db:seed`.

Only the agent integrating the change starts the dev server. If you are a subagent, ask for the URL instead of starting one. Stop only the process you started, by PID; never `pkill` a pattern, which kills the user's other checkouts.

## Sign in

Open the app and click **Continue with Local sign-in**. The issuer's login page lists accounts; pick one, and sign out to switch. Email and password sign-in works for an Admin created with `npx convex run setup:createAdmin '{"email":"…","password":"…","name":"…"}'`.

- `olivia@huia.test` is the seeded admin and sees the dashboard.
- `sam@huia.test` has signed in but has no access, so he sees the holding screen.
- Grant or revoke Sam on **Access**.

## Seeded data

`pnpm db:seed` writes the UOACYS organisation, 50 registrations, and:

- a free meetup with custom participant fields, answers, a sent and a scheduled campaign, and a badge template;
- a paid NZ$25 workshop with discount codes `EARLYBIRD` (20% off), `FRIENDS` ($5 off) and inactive `CREW`;
- a waitlist event with entries, a past closed event mostly checked in, a draft, and two more free events.

Dates are relative to the seed day.

## Payments

The paid workshop opens the emulator's checkout page with **Pay**, **Cancel** and **Let it expire**, each sending the signed webhooks Stripe would. Emulator state lives in `.convex/stripe-emulator.json`; `pnpm db:reset` clears it.

## Email

Read captured email at `/dev/mailbox` on the app's port. Without `RESEND_API_KEY` nothing is sent for real; each capture is marked sent and delivered through the Resend webhook path, so campaign stats move.

## Reset

Run `pnpm db:reset` to empty the database, file storage and Stripe emulator state, then seed again. It refuses cloud deployments; never work around that refusal.
