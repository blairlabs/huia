# Lectern

## Getting started

Install Node.js 22 or later and any recent pnpm. pnpm switches itself to the version pinned in `packageManager` in `package.json`. Then:

```bash
pnpm install
pnpm dev       # local Convex backend + app, no env vars needed
pnpm db:seed   # load the fixed dev dataset (no-op if already seeded)
```

`pnpm dev` starts an anonymous local Convex backend (state in `.convex/`, so it goes away with the checkout) and the app on the first free port from 3000. The port is saved in `.dev-ports.json` and reused, so several worktrees can run at once.

### Local sign-in

`pnpm dev` also runs [WorkOS Emulate](https://workos.com/docs/cli/emulate) on the first free port from 4100. AuthKit, the WorkOS SDK and the webhook handler talk to it instead of WorkOS. Its seed is rebuilt on each start from `convex/lib/devSeedFixtures.ts` plus the users, organisations and memberships already in the local Convex database, with the same ids `pnpm db:seed` uses. A fresh database therefore still lines up with a later `pnpm db:seed`, and organisations created at runtime survive an emulator restart.

Click **Continue with WorkOS**, then type an email or pick an account under **Pick an account**. There are no passwords. To switch users, sign out and sign in again.

| Account               | Sees                                                   |
| --------------------- | ------------------------------------------------------ |
| `olivia@lectern.test` | Owner of Harbour Events and Kiwi Code Club (picks one) |
| `sam@lectern.test`    | Member of Harbour Events                               |
| `nora@lectern.test`   | No organisation, so the create-organisation screen     |
| `priya@lectern.test`  | Invited to Harbour Events, not yet a member            |

Limits of the emulator:

- It keeps state in memory. The seeded users and orgs, plus anything already in the local Convex database, come back on restart; other WorkOS state created while it runs (such as an SSO connection) is lost.
- Its login page only signs in existing accounts, so sign-up with a new email returns to the login page.
- It cannot accept invitations in the browser. To accept one, call the API, then sign in as the invitee:

  ```bash
  curl -s -H "Authorization: Bearer sk_test_default" "http://localhost:4100/user_management/invitations?email=priya@lectern.test"
  curl -s -X POST -H "Authorization: Bearer sk_test_default" http://localhost:4100/user_management/invitations/<id>/accept
  ```

- The account page shows name and email only, because the emulator does not serve the profile and security widgets.

### Dev dataset

`pnpm db:seed` loads a small fixed dataset, enough to see every screen with realistic data. Dates are relative to the day you seed, so upcoming events stay upcoming.

- **Harbour Events** (payments enabled): a free meetup with custom participant fields, answers, a sent campaign with mixed delivery results, a scheduled campaign and a badge template; a NZ$25 workshop with discount codes (`EARLYBIRD` 20% off, `FRIENDS` $5 off, inactive `CREW`); a waitlist event with entries; a past, closed night market with most participants checked in; and a draft hackathon.
- **Kiwi Code Club** (not connected to Stripe): two free events, one with a parent who registered two children.
- 50 registrations in total, branding (icon, logo, accent colour) and event images.

Seeding sends no email. `pnpm db:reset` empties the local database, file storage and the Stripe emulator's state, then seeds again. WorkOS Emulate keeps its state in memory, so organisations created while it runs survive a reset until you restart `pnpm dev`. Both scripts work whether or not `pnpm dev` is running, and refuse to touch a cloud deployment. The dataset is data in `convex/lib/devSeedFixtures.ts` (people and organisations) and `convex/lib/devSeedEvents.ts` (everything else).

### Payments locally

`pnpm dev` also runs a Stripe emulator (`scripts/emulators/stripe/`, port 4200 or the next free one) and points the Stripe SDK at it, so no Stripe account or keys are needed. Paid checkout opens the emulator's checkout page, with **Pay**, **Cancel** and **Let it expire** buttons. "Connect with Stripe" opens its onboarding page, where **Complete onboarding** enables payments. Each action sends the same signed webhooks Stripe would. Harbour Events is seeded with payments already enabled and a NZ$25 event. Kiwi Code Club starts unconnected. Emulator state lives in `.convex/stripe-emulator.json` and `pnpm db:reset` clears it. When Lectern calls a Stripe route the emulator doesn't implement, the emulator logs it and returns a Stripe-style 404.

### Email locally

Against a local backend with no `RESEND_API_KEY`, email is not sent. It lands in a dev outbox you can read at `/dev/mailbox` (`pnpm dev` prints the URL). Each captured email is then marked sent and delivered through the same code that handles Resend webhooks, so campaign delivery stats move as they would in production. To send real email locally, set `RESEND_API_KEY` (and `EMAIL_FROM`) on the local deployment with `npx convex env set`.

## T3 Code

`t3.json` configures [T3 Code](https://t3.codes). New threads run in git worktrees, and each new worktree runs `scripts/setup-worktree.sh` before the agent starts. The script copies untracked `.env*` files (such as `.env.local`) from the main checkout without overwriting existing ones, runs `pnpm install --frozen-lockfile`, and seeds the local database. You can re-run it safely.

## Scripts

```bash
pnpm dev        # local backend and emulators, no env vars
pnpm dev:real   # real services, secrets from Infisical
pnpm env:sync   # copy Infisical /convex to the cloud dev deployment
pnpm db:seed
pnpm db:reset
pnpm build
pnpm lint
pnpm format
pnpm typecheck
```

## Real integrations

`pnpm dev:real` runs the app against a cloud dev Convex deployment, WorkOS, Stripe and Resend, with secrets from [Infisical](https://infisical.com). No emulators run in this mode.

### One-time setup

1. Log in to Convex (`npx convex login`) and create a dev deployment for the project.
2. Log in to Infisical: `infisical login`. The Nix shell includes the CLI.
3. Link the repo: run `infisical init` in the repo root and pick the project. Commit the `.infisical.json` it writes; it holds the project id, not secrets.
4. In the project's `dev` environment, create two folders and add the variables below.

`/web` is injected into the app (Vite and server functions):

```
CONVEX_DEPLOYMENT=dev:<deployment-name>
VITE_CONVEX_URL=https://<deployment-name>.convex.cloud
VITE_WORKOS_CLIENT_ID=
VITE_APP_URL=http://localhost:3000
WORKOS_API_KEY=
WORKOS_CLIENT_ID=
WORKOS_REDIRECT_URI=http://localhost:3000/auth/callback
```

`/convex` is copied to the Convex deployment's env:

```
WORKOS_JWT_ISSUER=   # access-token `iss`: https://api.workos.com/user_management/client_xxx
WORKOS_CLIENT_ID=
WORKOS_API_KEY=
WORKOS_WEBHOOK_SECRET=
STRIPE_SECRET_KEY=
STRIPE_WEBHOOK_SECRET=           # Connect webhook endpoint signing secret (checkout.session.*, see below)
STRIPE_ACCOUNT_WEBHOOK_SECRET=   # v2 account event destination signing secret (capability status, see below)
RESEND_API_KEY=
RESEND_WEBHOOK_SECRET=           # Resend webhook signing secret (delivery events, see below)
EMAIL_FROM=
APP_URL=http://localhost:3000
```

### Running

`pnpm dev:real` sets any `/convex` value that differs on the deployment named by `CONVEX_DEPLOYMENT`, then starts the app and `convex dev` with `/web` in the environment. It prints variable names, never values. It refuses to start if `CONVEX_DEPLOYMENT` is not a cloud deployment or if either folder holds a local emulator value. Run `pnpm env:sync` after changing `/convex` secrets while the app is running.

The app must run on the port in `VITE_APP_URL`, since WorkOS redirects there; the launcher warns if it had to pick another. `convex dev` writes the cloud deployment into `.env.local`; `pnpm dev:real` restores the file when it exits, so `pnpm dev` stays local.

### Webhooks

#### Resend webhook

All email goes through the [`@convex-dev/resend`](https://www.npmjs.com/package/@convex-dev/resend) component. Register a webhook in the [Resend dashboard](https://resend.com/webhooks) so campaign deliveries record sent, delivered, bounced, complained, and failed status.

**Delivery events** — `https://<deployment>.convex.site/webhooks/resend`

- Enable all `email.*` events
- Set the signing secret as `RESEND_WEBHOOK_SECRET`

#### Stripe webhooks

Register two webhook endpoints in the [Stripe dashboard](https://dashboard.stripe.com/webhooks).

**Checkout** — `https://<deployment>.convex.site/webhooks/stripe`

- Events from connected accounts
- Listen for `checkout.session.*`
- Set the signing secret as `STRIPE_WEBHOOK_SECRET`

**Accounts** — `https://<deployment>.convex.site/webhooks/stripe/accounts`

- Events from your account
- Listen for `v2.core.account[configuration.merchant].capability_status_updated`
- Set the signing secret as `STRIPE_ACCOUNT_WEBHOOK_SECRET`
