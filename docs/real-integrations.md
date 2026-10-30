# Real integrations

`pnpm dev:real` runs the app against a cloud dev Convex deployment, Authentik, Stripe and Resend, with secrets from [Infisical](https://infisical.com). No emulators run in this mode.

## One-time setup

1. Log in to Convex (`npx convex login`) and create a dev deployment for the project.
2. Log in to Infisical with `infisical login`.
3. Run `infisical init` in the repo root and pick the project. Commit the `.infisical.json` it writes. The file holds the project id, not secrets.
4. In the project's `dev` environment, create two folders and add the variables below.

`/web` goes into the app's environment, for Vite and server functions:

```
CONVEX_DEPLOYMENT=dev:<deployment-name>
VITE_CONVEX_URL=https://<deployment-name>.convex.cloud
VITE_APP_URL=http://localhost:3000
VITE_AUTHENTIK_ISSUER=https://<authentik>/application/o/<slug>/
VITE_AUTHENTIK_CLIENT_ID=
```

`/convex` goes into the Convex deployment's environment:

```
AUTHENTIK_ISSUER=https://<authentik>/application/o/<slug>/   # trailing slash required
AUTHENTIK_CLIENT_ID=
STRIPE_SECRET_KEY=
STRIPE_WEBHOOK_SECRET=
RESEND_API_KEY=
RESEND_WEBHOOK_SECRET=           # Resend webhook signing secret, see Webhooks below
EMAIL_FROM=
APP_URL=http://localhost:3000
```

The Authentik provider is a public client using PKCE. Its redirect URI is `<VITE_APP_URL>/auth/callback`. It must allow the `offline_access` scope so the app can refresh an ID token without sending the person back to sign in. The issuer string must be identical in both folders, including the trailing slash.

## Running

`pnpm dev:real` sets any `/convex` value that differs on the deployment named by `CONVEX_DEPLOYMENT`. It then starts the app and `convex dev` with `/web` in the environment. It prints variable names, never values. It refuses to start if `CONVEX_DEPLOYMENT` is not a cloud deployment or if either folder holds a local emulator value. Run `pnpm env:sync` after changing `/convex` secrets while the app is running.

`convex dev` writes the cloud deployment into `.env.local`. `pnpm dev:real` restores the file when it exits, so `pnpm dev` stays local.

## Webhooks

Resend and Stripe report back to Lectern through webhooks on the Convex deployment.

### Resend

All email goes through the [`@convex-dev/resend`](https://www.npmjs.com/package/@convex-dev/resend) component. Register a webhook in the [Resend dashboard](https://resend.com/webhooks) so campaign deliveries record sent, delivered, bounced, complained and failed status.

- URL: `https://<deployment>.convex.site/webhooks/resend`
- Enable all `email.*` events.
- Set the signing secret as `RESEND_WEBHOOK_SECRET`.

### Stripe

Register one webhook endpoint in the [Stripe dashboard](https://dashboard.stripe.com/webhooks) on the account that owns `STRIPE_SECRET_KEY`.

- URL: `https://<deployment>.convex.site/webhooks/stripe`
- Listen for `checkout.session.*`.
- Set the signing secret as `STRIPE_WEBHOOK_SECRET`.
