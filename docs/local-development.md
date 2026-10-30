# Local development

Install Node.js 24 or later and any recent pnpm. pnpm switches itself to the version pinned in `packageManager` in `package.json`. Then:

```bash
pnpm install
pnpm dev       # local Convex backend + app, no env vars needed
pnpm db:seed   # load the fixed dev dataset (no-op if already seeded)
```

`pnpm dev` starts an anonymous local Convex backend and the app on the first free port from 3000. The backend keeps its state in `.convex/`, so the state goes away with the checkout. `.dev-ports.json` saves the port for reuse, so several worktrees can run at once.

## Sign-in

`pnpm dev` runs a small OpenID Connect issuer from this repo (`scripts/emulators/localAuth/`) on the first free port from 4100. It speaks the same shape as Authentik: authorization code with PKCE, RS256 ID tokens, and a JWKS endpoint. Convex checks its tokens with the same `customJwt` provider a real Authentik issuer uses, so there is no Authentik process and no passwords.

Open the app and click **Continue**. The issuer's login page lists the seeded accounts. Pick one. To switch, sign out and pick again.

| Account               | Sees                                                        |
| --------------------- | ----------------------------------------------------------- |
| `olivia@lectern.test` | The organisation's dashboard. She is the seeded admin.      |
| `sam@lectern.test`    | The holding screen. He has signed in but has no access yet. |

Sign in as Olivia, open **Access**, and grant Sam access to try both sides.

The issuer rebuilds its account list on each start from `convex/dev/seedFixtures.ts` plus the users already in the local Convex database. Subjects are pinned, so a fresh database still lines up with a later `pnpm db:seed`, and people created at runtime show up after a restart.

The issuer keeps everything but its signing key in memory. It generates the key on first run under `.dev/`, so sessions survive a restart. Never use this issuer anywhere real.

## Dev dataset

`pnpm db:seed` loads a small fixed dataset with realistic data on every screen. Dates are relative to the day you seed, so upcoming events stay upcoming.

- UOACYS, the one organisation, with branding (icon, logo, accent colour) and a public description.
- Olivia is the admin. Sam has signed in and has no membership.
- A free meetup with custom participant fields, answers, a sent campaign with mixed delivery results, a scheduled campaign and a badge template.
- A NZ$25 workshop with discount codes: `EARLYBIRD` takes 20% off, `FRIENDS` takes $5 off, and `CREW` is inactive.
- A waitlist event with entries, a past closed night market with most participants checked in, a draft hackathon, and two more free events.
- 50 registrations in total, plus event images.

Seeding sends no email. `pnpm db:reset` empties the local database, file storage and the Stripe emulator's state, then seeds again. Both scripts work whether or not `pnpm dev` is running, and refuse to touch a cloud deployment. The people and the organisation live in `convex/dev/seedFixtures.ts`. Everything else lives in `convex/dev/seedEvents.ts`.

## Payments

`pnpm dev` also runs a Stripe emulator (`scripts/emulators/stripe/`, port 4200 or the next free one) and points the Stripe SDK at it, so you need no Stripe account or keys. Paid checkout opens the emulator's checkout page, with **Pay**, **Cancel** and **Let it expire** buttons. Each button sends the same signed webhooks Stripe would. The NZ$25 workshop exercises paid checkout.

The emulator keeps its state in `.convex/stripe-emulator.json`, and `pnpm db:reset` clears it. When Lectern calls a Stripe route the emulator doesn't implement, the emulator logs the call and returns a Stripe-style 404.

There is one Stripe account, the one that owns `STRIPE_SECRET_KEY`. There is no Connect onboarding.

## Email

A local backend with no `RESEND_API_KEY` sends no email. Each email lands in a dev outbox at `/dev/mailbox`, and `pnpm dev` prints the URL. Lectern then marks each captured email sent and delivered through the same code that handles Resend webhooks, so campaign delivery stats move as they would in production.

To send real email locally, set `RESEND_API_KEY` and `EMAIL_FROM` on the local deployment with `npx convex env set`.

## Scripts

```bash
pnpm dev             # local backend and emulators, no env vars
pnpm dev:real        # real services, secrets from Infisical
pnpm env:sync        # copy Infisical /convex to the cloud dev deployment
pnpm db:seed
pnpm db:reset
pnpm build
pnpm start           # serve .output/server/index.mjs on PORT
pnpm lint
pnpm format
pnpm typecheck
pnpm check:changed   # fast checks for this branch's changes since origin/main
pnpm test
```

`pnpm install` points git at `.githooks`, so a commit also formats and lints the staged files. The hook is a convenience, not a gate. `git commit --no-verify` skips it, and CI runs the full checks.

## T3 Code

`t3.json` configures [T3 Code](https://t3.codes). New threads run in git worktrees, and each new worktree runs `scripts/setup-worktree.sh` before the agent starts. The script runs `pnpm install --frozen-lockfile` and `pnpm db:seed`, and is safe to re-run.
