# Deploy Huia for your organisation

Huia runs on two hosted services. [Convex Cloud](https://www.convex.dev) holds the data and runs the backend, and a [Cloudflare Worker](https://workers.cloudflare.com) serves the site. One command deploys both from a checkout of this repository, with [Alchemy](https://alchemy.run). There is no server to look after.

## Before you start

You need:

- Node.js 24 or later and pnpm.
- A Convex team. The free plan is enough for one organisation.
- A Cloudflare account with a `workers.dev` name: open **Workers & Pages** in the Cloudflare dashboard once to choose it. Alchemy's own record of the site is served there, and so is the site unless you give it a domain. To use your own domain, such as `events.example.org`, its zone must be on that account.

### Cost

Convex's free plan is enough for one organisation. On Cloudflare, use Workers Paid, from $5 a month, for real events. The free plan allows 10 ms of CPU for each request, and an event page uses about 10.5 ms, or 67 to 168 ms when Cloudflare has just started the Worker. The Worker is also 2.8 MB compressed, close to the free plan's 3 MB limit. The free plan is fine for trying Huia.

### Get Huia

Get the release you want to run. The first release with this deployment is the one after `v0.1.9`:

```sh
git clone https://github.com/blairlabs/huia.git
cd huia
git checkout <tag>
pnpm install
```

## Connect your accounts

Alchemy keeps the credentials in a profile on your machine, under `~/.alchemy/`.

```sh
pnpm alchemy profile edit --add Cloudflare
pnpm alchemy profile edit --add Convex
```

For Cloudflare, sign in through the browser or paste an API token. If you sign in through the browser, turn on **Account API Token Provisioning** on Cloudflare's consent page. For Convex, create a team access token in your team's settings and paste it. Leave the team ID blank.

Where nobody can answer a prompt, such as in CI, set `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` and `CONVEX_ACCESS_TOKEN` instead, and add `--yes` to the deploy command so that Alchemy may create its record. The API token must be able to edit Workers and the account's Secrets Store, where Alchemy keeps the keys to that record. Give CI the site's [settings](#settings) as well: a deploy without them takes the site's domain away and removes its email, single sign-on and Stripe variables.

Alchemy sends its authors anonymous usage data. Set `DO_NOT_TRACK=1` in the environment to turn that off.

## Deploy

```sh
pnpm alchemy deploy --stage production
```

A stage is one site. Its name is part of the Convex project and the Worker, both called `huia-<stage>`, and of the `workers.dev` address. Use up to 40 lowercase letters, digits and single hyphens.

The first deploy:

1. Creates the Convex project and its production deployment.
2. Generates `BETTER_AUTH_SECRET` and `AUTH_PROXY_SECRET` and stores them on Convex.
3. Pushes the backend, then stores its signing keys in `JWKS`.
4. Builds the site and uploads it as a Worker.

It ends by printing the site's address and a link to its Convex dashboard. Every later deploy changes only what differs, in the same order, so the site never runs ahead of its backend. Run `pnpm alchemy plan --stage production` to see what a deploy would change without changing the site.

Alchemy records what it deployed in your Cloudflare account, in a Worker named `alchemy-state-huia`, so you can deploy from another machine that has the same accounts connected and the same settings. The first plan or deploy creates that Worker. To create it as a step of its own, run `pnpm alchemy state bootstrap` first.

Then check the site:

```sh
curl -i https://<your hostname>/health
```

It answers `200` and `ok`, with `x-frame-options: DENY` among the headers. Then sign in once the first admin exists, which shows that the site reaches Convex.

### Settings

Every setting is optional. Put them in `.env` at the root of the checkout, or in the environment, then deploy.

| Setting                                                            | Purpose                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `HUIA_DOMAIN`                                                      | The site's own hostname, such as `events.example.org`. Cloudflare adds the DNS record and certificate. The `workers.dev` address is then turned off. If Cloudflare refuses the hostname, the deploy fails with the earlier address already off: correct or remove the setting, then deploy again. |
| `RESEND_API_KEY`, `EMAIL_FROM`, `RESEND_WEBHOOK_SECRET`            | Send email through [Resend](https://resend.com). See [email](#email).                                                                                                                                                                                                                             |
| `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_NAME` | Sign Admins in through your identity provider. See [single sign-on](#single-sign-on).                                                                                                                                                                                                             |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`                       | Take payment for paid Events. See [Stripe payments](#stripe-payments).                                                                                                                                                                                                                            |
| `VITE_SENTRY_DSN`                                                  | Turns on browser error reporting. See [error tracking](error-tracking.md).                                                                                                                                                                                                                        |
| `HUIA_OTLP_TRACES_URL`                                             | Sends the Worker's traces to an OTLP/HTTP endpoint, such as `https://otel.example.org/v1/traces`: one span for each sign-in, MCP, feed and sitemap request, named by method and route. Requests carry no credentials, so the collector must accept them without.                                  |
| `BETTER_AUTH_SECRET`, `AUTH_PROXY_SECRET`                          | Only to [restore a site's own secrets](#the-auth-secrets). Leave them unset to have them generated.                                                                                                                                                                                               |
| `HUIA_DISPOSABLE_STAGE`                                            | The one stage that may be destroyed. See [remove a test site](#remove-a-test-site).                                                                                                                                                                                                               |

The site's address is also `APP_URL` on Convex, which links in emails and Stripe Checkout use. Keep it the same while Checkouts are outstanding.

The deploy owns these Convex variables, so never change them in the Convex dashboard:

- `APP_URL`, and each email, single sign-on and Stripe setting that has a value. A deploy that pushes the backend writes them again, and removes one whose setting you removed. The first deploy that names a variable refuses to replace a value that was set on the deployment by hand.
- `BETTER_AUTH_SECRET`, `AUTH_PROXY_SECRET` and `JWKS` are made once. A deploy stops if an auth secret has changed, and stores `JWKS` again if it is missing.

A deploy leaves every other Convex variable alone. So a setting you would rather keep out of `.env` can be set in the Convex dashboard instead, under **Settings › Environment variables**.

## Create the first admin

Nobody can create an account on the sign-in page. Open the Convex dashboard link that the deploy printed, choose **Functions**, find `setup:createAdmin`, and run it with:

```json
{ "name": "Ada Lovelace", "email": "ada@example.org", "password": "at least 12 characters" }
```

That person signs in with the email and password. Running it again for the same email sets a new password. Every other Admin is someone an Admin grants on **Access** after they sign in with single sign-on.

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

## Day to day

| To                 | Do                                                                                                                        |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| Update Huia        | `git fetch --tags`, `git checkout <tag>`, `pnpm install`, `pnpm check:worker`, then deploy and [check the site](#deploy). |
| Go back a release  | Check out the earlier tag and do the same.                                                                                |
| Change a setting   | Edit `.env`, then deploy.                                                                                                 |
| Read the site logs | The Worker's logs in the Cloudflare dashboard. [Error tracking](error-tracking.md) lists the messages.                    |
| Read backend logs  | Convex dashboard, **Logs**.                                                                                               |

A deploy pushes the backend before it builds the Worker. `pnpm check:worker` builds the Worker and starts it on your machine without touching the site, so run it first: a release that does not build then changes nothing. If the backend push fails, the site stays on the version it had. Going back fails that way when the newer release stored data the earlier one does not accept. If the Worker upload fails after the push, the earlier Worker keeps serving the site against the new backend until you deploy again.

### The auth secrets

`BETTER_AUTH_SECRET` signs sessions. `AUTH_PROXY_SECRET` lets Convex trust the visitor address the Worker forwards, which rate-limits sign-in and Verification code emails; the Worker gets the same value as `HUIA_AUTH_PROXY_SECRET`. A site keeps both for life, and a deploy that would change either stops before it changes anything.

If Alchemy's record of the site is lost, copy both values from the Convex dashboard into `.env`, beside the settings the site was deployed with, and run `pnpm alchemy deploy --stage production --adopt`.

### Remove a test site

A deploy refuses to delete or replace the Convex project, its deployment or the auth secrets. To remove a site you tried Huia with, name its stage as disposable, deploy once, then destroy it:

```sh
HUIA_DISPOSABLE_STAGE=test pnpm alchemy deploy --stage test
pnpm alchemy destroy --stage test
```

This deletes the stage's data. `HUIA_DISPOSABLE_STAGE` names one stage, so a value left in `.env` cannot expose another.
