# Deploy Huia for your organisation

Huia runs on two hosted services. [Convex Cloud](https://www.convex.dev) holds the data and runs the backend, and a [Cloudflare Worker](https://workers.cloudflare.com) serves the site. One command deploys both from a checkout of this repository, with [Alchemy](https://alchemy.run). There is no server to look after, and no Docker image: Cloudflare and Convex Cloud are the only supported way to run Huia.

Follow the steps in order, from the root of the checkout.

**If you are an AI agent**, a person must do four things: create the tokens and [connect the accounts](#3-connect-your-accounts), put secrets in `.env`, approve each `deploy`, `destroy` and `state teardown`, and [create the first admin](#6-create-the-first-admin). Never ask for a token, secret or password in chat. Your terminal cannot answer Alchemy's approval prompts, so show the person what will change, and once they approve, run the command with `--yes`. For a `deploy`, show the output of `plan` with the same flags, and for a `destroy`, its output with `--dry-run`. For `state teardown`, say that it deletes the record of every stage.

## Cost

- **Convex:** the free plan is enough for one organisation.
- **Cloudflare:** use Workers Paid, from $5 a month, for real events. The free plan allows 10 ms of CPU for each request, and an event page uses about 10.5 ms, or 67 to 168 ms when Cloudflare has just started the Worker. The free plan is fine for trying Huia.

## 1. Before you start

You need:

- Node.js 24 or later and pnpm.
- A Convex team.
- A Cloudflare account with a `workers.dev` name: open **Workers & Pages** in the Cloudflare dashboard once to choose it. Alchemy's own record of the site is served there, and so is the site unless you give it a domain.
- For your own domain, such as `events.example.org`, its zone on that Cloudflare account.

Choose a **stage**, the name of one site: `production` for the real one, `test` to try Huia first. Use up to 40 lowercase letters, digits and single hyphens. The Convex project and the Worker are both called `huia-<stage>`, which is also part of the `workers.dev` address. The commands below use `production`: put your stage in its place.

## 2. Get Huia

```sh
git clone https://github.com/blairlabs/huia.git
cd huia
git tag --sort=-v:refname | head -1
```

Check out the tag that prints. If it is `v0.1.24`, which cannot be deployed this way, stay on `main`. Then:

```sh
pnpm install
ls alchemy.run.ts
```

Alchemy sends its authors anonymous usage data. To turn that off on this machine, do it before you run Alchemy for the first time:

```sh
mkdir -p ~/.alchemy && echo true > ~/.alchemy/telemetry-disabled
```

Setting `DO_NOT_TRACK=1` in the shell does the same for one shell. It has no effect in `.env`.

## 3. Connect your accounts

Create two tokens.

**Cloudflare:** a custom API token with only these permissions, limited to the one account and, for a domain, its zone:

| Permission                       | Needed for                                                                         |
| -------------------------------- | ---------------------------------------------------------------------------------- |
| Account › Workers Scripts › Edit | The site's Worker, its address and its domain.                                     |
| Account › Secrets Store › Edit   | The two keys to Alchemy's record. Read is not enough, because a Worker binds them. |
| Zone › Zone › Read               | Only with `HUIA_DOMAIN`: finding the domain's zone. No DNS permission is needed.   |

**Convex:** a team access token, from your team's settings. It reaches every project in the team, and a narrower project token is refused because the first deploy creates the project. To limit what it reaches, give Huia a Convex team of its own. The token belongs to the person who created it.

Then run these in your own terminal and paste the tokens when asked:

```sh
pnpm alchemy profile edit --add Cloudflare
pnpm alchemy profile edit --add Convex
pnpm alchemy profile show
```

For Cloudflare, choose **API Token or API Key**, then **API Token**. The account ID is in the dashboard under **Workers & Pages › Account details**. For Convex, leave the team ID blank. The last command shows both providers connected. Alchemy keeps the tokens in a profile on this machine, under `~/.alchemy/`.

Alchemy recommends signing in to Cloudflare through the browser instead. That asks for far more than Huia needs: its first choice, **All Scopes**, covers everything on offer, including editing DNS. If you use it, choose **Basic Scopes**.

## 4. Create the state store

```sh
pnpm alchemy state bootstrap
```

It ends by saying that the state store is ready. The store is Alchemy's record of what it deployed: a Worker named `alchemy-state-huia` in your Cloudflare account, and two keys in the account's Secrets Store. All stages share it. Without this step, the first `plan` or `deploy` creates it, so a `plan` would not be the read-only command it looks like.

## 5. Deploy

Put any [settings](#settings) you already have in `.env`. None is required. Then:

```sh
pnpm alchemy plan --stage production
pnpm alchemy deploy --stage production
```

`plan` shows what a deploy would change and leaves the site alone. The first deploy:

1. Creates the Convex project and its production deployment.
2. Generates `BETTER_AUTH_SECRET` and `AUTH_PROXY_SECRET` and stores them on Convex.
3. Pushes the backend, then stores its signing keys in `JWKS`.
4. Builds the site and uploads it as a Worker.

It ends by printing the site's address as `url` and a link to its Convex dashboard as `convexDashboard`. Every later deploy changes only what differs, in the same order, so the site never runs ahead of its backend.

### Check the site

```sh
curl -i https://<your hostname>/health
```

It answers `200` and `ok`, with `x-frame-options: DENY` among the headers. That shows the Worker runs. Signing in, once the first admin exists, shows that it reaches Convex.

## 6. Create the first admin

Nobody can create an account on the sign-in page. Open the Convex dashboard link that the deploy printed, choose **Functions**, find `setup:createAdmin`, and run it with:

```json
{ "name": "Ada Lovelace", "email": "ada@example.org", "password": "at least 12 characters" }
```

That person signs in at `/login` with the email and password. Running it again for the same email sets a new password. Every other Admin is someone an Admin grants on **Access** after they sign in with single sign-on.

The site now works. Verification codes, tickets and other messages need [email](#email).

## Settings

Every setting is optional. Put them in `.env` at the root of the checkout, which Git ignores, then deploy. A variable of the same name in the shell wins over `.env`.

**Deploy with the same settings every time.** A deploy from a machine without them takes the site's domain away and removes its email, single sign-on and Stripe variables. The settings apply to whichever stage you deploy, so [give a test site its own file](#remove-a-site).

| Setting                                                            | Purpose                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `HUIA_DOMAIN`                                                      | The site's own hostname, such as `events.example.org`. Cloudflare adds the DNS record and certificate. The `workers.dev` address is then turned off. If Cloudflare refuses the hostname, the deploy fails with the earlier address already off: correct or remove the setting, then deploy again. |
| `RESEND_API_KEY`, `EMAIL_FROM`, `RESEND_WEBHOOK_SECRET`            | Send email through [Resend](https://resend.com). See [email](#email).                                                                                                                                                                                                                             |
| `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_NAME` | Sign Admins in through your identity provider. See [single sign-on](#single-sign-on).                                                                                                                                                                                                             |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`                       | Take payment for paid Events. See [Stripe payments](#stripe-payments).                                                                                                                                                                                                                            |
| `VITE_SENTRY_DSN`                                                  | Turns on browser error reporting. See [error tracking](error-tracking.md).                                                                                                                                                                                                                        |
| `HUIA_OTLP_TRACES_URL`                                             | Sends the Worker's traces to an OTLP/HTTP endpoint, such as `https://otel.example.org/v1/traces`: one span for each sign-in, MCP, feed and sitemap request, named by method and route. Requests carry no credentials, so the collector must accept them without.                                  |
| `BETTER_AUTH_SECRET`, `AUTH_PROXY_SECRET`                          | Only to [restore a site's own secrets](#the-auth-secrets). Leave them unset to have them generated.                                                                                                                                                                                               |
| `HUIA_DISPOSABLE_STAGE`                                            | The one stage that may be destroyed. See [remove a site](#remove-a-site).                                                                                                                                                                                                                         |

The site's address is also `APP_URL` on Convex, which links in emails and Stripe Checkout use. Keep it the same while Checkouts are outstanding.

The deploy owns these Convex variables, so change them in the Convex dashboard only to [replace a leaked secret](#replace-a-leaked-secret):

- `APP_URL`, and each email, single sign-on and Stripe setting that has a value. A deploy that pushes the backend writes them again, and removes one whose setting you removed. The first deploy that names a variable refuses to replace a value that was set on the deployment by hand.
- `BETTER_AUTH_SECRET`, `AUTH_PROXY_SECRET` and `JWKS` are made once. A deploy stops if an auth secret has changed, and stores `JWKS` again if it is missing.

A deploy leaves every other Convex variable alone. So a setting you would rather keep out of `.env` can be set in the Convex dashboard instead, under **Settings › Environment variables**.

## Email

Huia sends confirmations, tickets, campaigns and verification codes through Resend.

1. In Resend, add the domain you will send from and add the DNS records it shows. Wait until Resend verifies them.
2. Create an API key with full access.
3. Set `RESEND_API_KEY` and `EMAIL_FROM`, then deploy.
4. So that campaigns show delivery status, add a webhook in Resend for the `email.*` events at `https://<deployment>.convex.site/webhooks/resend`, set `RESEND_WEBHOOK_SECRET` to its signing secret, then deploy.

## Single sign-on

Huia signs Admins in through any OpenID Connect provider. With Authentik:

1. In Authentik, create an **OAuth2/OpenID Provider** ([guide](https://docs.goauthentik.io/add-secure-apps/providers/oauth2/)) and an application that uses it.
2. Set the redirect URI to `https://<your hostname>/api/auth/callback/oidc` and keep the `openid`, `profile` and `email` scopes.
3. Make Authentik send `email_verified: true` for addresses you trust ([how](https://docs.goauthentik.io/add-secure-apps/providers/oauth2/verify-email-address)). By default it sends `false`, and Huia never links an unverified email to an Admin.
4. Set these, then deploy:

| Setting              | Purpose                                                                  |
| -------------------- | ------------------------------------------------------------------------ |
| `OIDC_ISSUER`        | Issuer URL. Huia reads `.well-known/openid-configuration` beneath it.    |
| `OIDC_CLIENT_ID`     | Client ID.                                                               |
| `OIDC_CLIENT_SECRET` | Client secret. Leave it unset for a public client, which uses PKCE only. |
| `OIDC_NAME`          | Name on the button, as in "Continue with Authentik". Defaults to "SSO".  |

The sign-in page then shows a button for the provider. Someone whose verified email matches an Admin signs in as that Admin. Anyone else lands on the holding screen until an Admin grants them access.

## Stripe payments

Paid Events take payment through Stripe. Create the restricted key and the webhook destination by hand, as [Stripe operations](stripe-operations.md) describes, set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`, then deploy.

## Update and go back

To update, check out the newer tag, then build it on your machine before you touch the site:

```sh
git fetch --tags
git checkout <tag>
pnpm install
pnpm check:worker
pnpm alchemy state bootstrap
pnpm alchemy deploy --stage production
```

`pnpm check:worker` matters because a deploy pushes the backend before it builds the Worker. A release that does not build then changes nothing. `state bootstrap` brings the state store up to date when the release has a newer Alchemy, and otherwise changes nothing. Finish by [checking the site](#check-the-site).

To go back, do the same with the earlier tag. Two things can refuse it, and both leave the site on the version it had:

- The newer release stored data the earlier one does not accept, so the backend push fails.
- The newer release updated the state store, and the earlier one's Alchemy will not use it.

Then fix the problem in a newer release instead. If the Worker upload fails after the push, the earlier Worker keeps serving the site against the new backend until you deploy again.

The Worker's logs are in the Cloudflare dashboard, and [error tracking](error-tracking.md) lists the messages. The backend's are in the Convex dashboard under **Logs**.

## The auth secrets

`BETTER_AUTH_SECRET` signs sessions. `AUTH_PROXY_SECRET` lets Convex trust the visitor address the Worker forwards, which rate-limits sign-in and Verification code emails; the Worker gets the same value as `HUIA_AUTH_PROXY_SECRET`. A deploy that would change either stops before it changes anything.

### Recover a lost state store

If the state store is lost, the site keeps running, but the next deploy stops with `OwnedBySomeoneElse`, because Alchemy no longer knows the site is its own.

First, once for all stages: if the Worker `alchemy-state-huia` still exists but Alchemy cannot read the store, remove what is left with the `teardown` command under [remove a site](#remove-a-site), which deletes the record of every stage. Then run `pnpm alchemy state bootstrap`.

Then, for each stage:

1. Put the settings the site was last deployed with in `.env`.
2. Copy `BETTER_AUTH_SECRET` and `AUTH_PROXY_SECRET` from the Convex dashboard, under **Settings › Environment variables**, into the same file. Without them the deploy stops and changes nothing.
3. Run `pnpm alchemy deploy --stage production --adopt`, which takes the existing project, deployment and Worker over again. Use `--adopt` only here.
4. [Check the site](#check-the-site), then remove both secrets from `.env`.

### Replace a leaked secret

For `AUTH_PROXY_SECRET`, set the output of `openssl rand -hex 32` in the Convex dashboard, put the same value in `.env`, deploy, then remove it from `.env`. Verification codes fail until the deploy ends.

`BETTER_AUTH_SECRET` also encrypts the signing keys, so they must be replaced with it. Everyone is signed out, and sign-in fails until the last step:

1. In the Convex dashboard, set `BETTER_AUTH_SECRET` to the output of `openssl rand -hex 32`, and delete `JWKS`.
2. Under **Functions**, run `authKeys:rotateKeys` with `{}`.
3. Put the same `BETTER_AUTH_SECRET` in `.env`, then deploy. The deploy stores the new keys in `JWKS`.
4. Sign in to check, then remove the secret from `.env`.

## Remove a site

**This deletes the site's data for good.** Export anything you need first.

A deploy refuses to delete or replace the Convex project, its deployment or the auth secrets. Name the stage as disposable, deploy once, then destroy it:

```sh
HUIA_DISPOSABLE_STAGE=test pnpm alchemy deploy --stage test
pnpm alchemy destroy --stage test
```

`HUIA_DISPOSABLE_STAGE` names one stage, so a value left in `.env` cannot expose another. To keep a test site off the real site's domain and secrets, put its settings in `.env.test` and add `--env-file .env.test` to its `plan`, `deploy` and `destroy` commands.

To remove everything, destroy every stage, then:

1. Run `pnpm alchemy state list --recursive`. Continue only when it lists nothing: without its record, Alchemy cannot destroy a stage.
2. Delete the state store and its two keys, which no `destroy` does:

   ```sh
   pnpm alchemy state teardown --backend cloudflare --name alchemy-state-huia
   ```

3. Remove the tokens from this machine with `pnpm alchemy profile edit --remove Cloudflare --remove Convex`, then delete them in the Cloudflare and Convex dashboards.
4. Delete what you made by hand: the Resend and Stripe webhooks and API keys, and the application in your identity provider.

## Deploy from CI

Where there is no profile, set `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` and `CONVEX_ACCESS_TOKEN`, with the [same permissions](#3-connect-your-accounts), and add `--yes` to the deploy command. When they are set, they are used even where a profile exists. Set `DO_NOT_TRACK=1` to turn off usage data, and give CI every one of the site's [settings](#settings).
