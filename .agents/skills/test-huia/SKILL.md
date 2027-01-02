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

Open the app and click **Continue with SSO**. The issuer's login page lists accounts; pick one, and sign out to switch. Email and password sign-in works for an Admin created with `npx convex run setup:createAdmin '{"email":"…","password":"…","name":"…"}'`.

- `olivia@wrenfield.example.org` is the seeded admin and sees the dashboard.
- `sam@wrenfield.example.org` has signed in but has no access, so he sees the holding screen.
- Grant or revoke Sam on **Access**.

## Seeded data

`pnpm db:seed` writes Wrenfield Commons, a fictional community group, with three email notifications (one unverified), 50 registrations, and:

- Wrenfield Tech Night, a free evening with custom participant fields, answers, a sent and a scheduled campaign, and a badge template;
- Woodworking for Beginners, a paid NZ$25 workshop with completed payments, discount codes `EARLYBIRD` (20% off), `FRIENDS5` ($5 off) and inactive `HELPERS`, and two disputed payments: one Suspended ticket and one Void ticket;
- Midwinter Dinner on the waitlist with entries;
- Spring Night Market, a past closed two-day event with Friday night and Saturday night check-in sessions, mostly checked in;
- Kids Coding Club, capacity-limited to 25 with several children per caregiver email;
- Community Hackathon as a draft, and Python for Beginners.

Nobody has a profile picture and the organisation has no icon, so avatars show their generated fallbacks.

Dates are relative to the seed day.

## Payments

The paid workshop opens the emulator's checkout page with **Pay**, **Cancel** and **Let it expire**, each sending the signed webhooks Stripe would. Emulator state lives in `.convex/stripe-emulator.json`; `pnpm db:reset` clears it.

## Email

Read captured email at `/dev/mailbox` on the app's port. Without `RESEND_API_KEY` nothing is sent for real; each capture is marked sent and delivered through the Resend webhook path, so campaign stats move.

## Reset

Run `pnpm db:reset` to empty the database, file storage and Stripe emulator state, then seed again. It refuses cloud deployments; never work around that refusal.

## A whole event day

`pnpm e2e:event-day` plays a full day against its own temporary copy of Huia: five main events, a rush of registrations, payments, imports, cancellations, campaigns and scanning at the doors. It then compares the database, dashboard and exports with its own record of what each person did. It needs no `pnpm dev`, picks free ports and cleans up after itself. A red run is a finding, not a broken script: it names what a person would have experienced.

- The small day takes about 5 minutes. `--profile large` runs a bigger crowd. `--people`, `--seats` and `--helpers` change the sizes.
- `--seed <seed>` repeats the people, what they type and their choices. Timing still varies, so who gets the last seat can too.
- To add a scenario, write it in the file in `scripts/event-day/` that fits its topic, and call it from a `Scene` in `story.ts` or `doorScenes.ts`. If it needs a new check, add a rule: to `rules.ts` with a case in `rules.test.ts` when it compares the day's record with the final state, or beside the scene when only the scene can tell.
- Expect what a person would reasonably expect, never what the app does now. Prove a new check by breaking the app in a scratch worktree and watching it fail.
- Past bugs cluster around answers that never arrived, pages that were open too long, an event filling up or closing meanwhile, and text that looks like code. Start there.
