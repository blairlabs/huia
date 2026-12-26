# Deploy Huia for your organisation

Deploying Huia gives your organisation a live site backed by two hosted services: [Convex Cloud](https://www.convex.dev) holds the data and runs the backend, and a [Cloudflare Worker](https://workers.cloudflare.com) serves the site. One command deploys both from a checkout of this repository using [Alchemy](https://alchemy.run), which keeps a small state store in your Cloudflare account so later deploys only change what differs.

```mermaid
flowchart LR
    Browser["Browser"]

    subgraph Cloudflare["Cloudflare account"]
        Worker["Cloudflare Worker (site)"]
        State["State store (alchemy-state-store)"]
    end

    Convex["Convex Cloud (data and backend)"]

    subgraph Machine["Your machine"]
        Alchemy["Alchemy"]
    end

    Browser --> Worker
    Worker --> Convex
    Alchemy -->|"1. pushes backend"| Convex
    Alchemy -->|"2. uploads site"| Worker
    Alchemy -->|"reads and writes state"| State
```

Getting a site running takes six steps: check the prerequisites, clone the repository, connect your Cloudflare and Convex accounts, create the state store, deploy, and create the first admin. Optional features such as a custom domain, email, single sign-on and Stripe payments can be added before the first deploy or later.

Follow the numbered steps in order, running every command from the root of the checkout.

## Cost

- **Convex:** the free plan is enough for one organisation.
- **Cloudflare:** use Workers Paid, from $5 a month, for real events. The free plan allows 10 ms of CPU for each request, while an event page uses about 10.5 ms, or 67 to 168 ms when Cloudflare has just started the Worker. The free plan is fine for trying Huia.

## 1. Before you start

Make sure you have:

- Node.js 24.2 or later and pnpm.
- A Convex team.
- A Cloudflare account with a `workers.dev` name: open **Workers & Pages** in the Cloudflare dashboard once to choose it. Alchemy's state store is served there, and your site will be too unless you give it a domain.
- For your own domain, such as `events.example.org`, its zone on that Cloudflare account.

Next, choose a **stage** name for this site: `production` for the real one, or `test` to try Huia first. Use up to 40 lowercase letters, digits and single hyphens. Both the Convex project and the Worker are called `huia-<stage>`, which is also part of the `workers.dev` address. The commands below use `production`; substitute your stage name if you choose another.

## 2. Get Huia

Clone the repository and install its dependencies:

```sh
git clone https://github.com/blairlabs/huia.git
cd huia
pnpm install
```

Deploy from `main`, the branch this checks out.

Alchemy sends its authors anonymous usage data. To turn that off on this machine, do so before running Alchemy for the first time:

```sh
mkdir -p ~/.alchemy && echo true > ~/.alchemy/telemetry-disabled
```

To turn it off for one shell session instead, set `DO_NOT_TRACK=1` in the shell. It has no effect in `.env`.

## 3. Connect your accounts

Alchemy needs credentials for both Cloudflare and Convex so it can create and update resources on your behalf. Create two tokens first.

**Cloudflare:** create a custom API token limited to the one account and, for a domain, its zone. Grant only these permissions:

| Permission                       | Needed for                                                           |
| -------------------------------- | -------------------------------------------------------------------- |
| Account › Workers Scripts › Edit | The site's Worker, its address and its domain.                       |
| Account › Secrets Store › Edit   | The two keys to Alchemy's record. Edit, because a Worker binds them. |
| Zone › Zone › Read               | Only with `HUIA_DOMAIN`: finding the domain's zone.                  |

**Convex:** create a team access token from your team's settings. Choose a team token rather than a project token, because the first deploy creates the project. A team token reaches every project in the team and belongs to the person who created it; to limit what it reaches, give Huia a Convex team of its own.

Save both tokens in your local Alchemy profile by running these commands in your own terminal and pasting each token when asked:

```sh
pnpm alchemy profile edit --add Cloudflare
pnpm alchemy profile edit --add Convex
pnpm alchemy profile show
```

- For Cloudflare, choose **API Token or API Key**, then **API Token**. Your account ID is in the dashboard under **Workers & Pages › Account details**.
- For Convex, leave the team ID blank.

The last command confirms both providers are connected. Alchemy stores the tokens in a profile on this machine, under `~/.alchemy/`.

You can also sign in to Cloudflare through the browser instead of creating a token: choose **OAuth**, then **Basic Scopes**. Skip the first choice, **All Scopes**, which grants far more than Huia needs, including editing DNS.

## 4. Create the state store

Alchemy keeps its record of what it deployed in a shared state store inside your Cloudflare account: a Worker named `alchemy-state-store` and two keys in the account's Secrets Store. All stages share this store, and so does any other project in the account that uses Alchemy's default store.

Create it before your first `plan` (which otherwise does so itself):

```sh
pnpm alchemy state bootstrap
```

The command ends by saying that the state store is ready.

## 5. Deploy

If you already have any [settings](#settings), put them in `.env` at the root of the checkout. None is required.

Preview what Alchemy will create, then deploy:

```sh
pnpm alchemy plan --stage production
pnpm alchemy deploy --stage production
```

`plan` shows what a deploy would change and leaves the site alone. The first deploy runs four steps in order:

1. Creates the Convex project and its production deployment.
2. Generates `BETTER_AUTH_SECRET` and `AUTH_PROXY_SECRET` and stores them on Convex.
3. Pushes the backend, then stores its signing keys in `JWKS`.
4. Builds the site and uploads it as a Worker.

When it finishes, Alchemy prints the site's address as `url` and a link to its Convex dashboard as `convexDashboard`. Every later deploy updates only what has changed, in the same order, so the site never runs ahead of its backend.

### Check the site

Verify that the Worker responds:

```sh
curl -i https://<your hostname>/health
```

Expect `200` with a body of `ok` and `x-frame-options: DENY` among the headers. That confirms the Worker is running; signing in once the first admin exists confirms it reaches Convex.

## 6. Create the first admin

A fresh site needs an initial admin account, created from the Convex dashboard. Open the Convex dashboard link that the deploy printed, choose **Functions**, find `setup:createAdmin`, and run it with:

```json
{ "name": "Ada Lovelace", "email": "ada@example.org", "password": "at least 12 characters" }
```

That person signs in at `/login` with that email and password. Running `setup:createAdmin` again for the same email sets a new password. Every other admin is someone an existing admin grants on **Access** after they sign in with single sign-on.

The site now works. Verification codes, tickets and other messages need [email](#email).

## Settings

Every setting is optional. Put them in `.env` at the root of the checkout, which Git ignores, then deploy. A variable of the same name in the shell wins over `.env`.

> **Deploy with the same settings every time.** A deploy from a machine without them takes the site's domain away and removes its email, single sign-on and Stripe variables. The settings apply to whichever stage you deploy, so [give a test site its own file](#remove-a-site).

| Setting                                                            | Purpose                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `HUIA_DOMAIN`                                                      | The site's own hostname, such as `events.example.org`. Cloudflare adds the DNS record and certificate, and turns off the `workers.dev` address. If Cloudflare refuses the hostname, the deploy fails with the earlier address already off: correct or remove the setting, then deploy again. |
| `RESEND_API_KEY`, `EMAIL_FROM`, `RESEND_WEBHOOK_SECRET`            | Send email through [Resend](https://resend.com). See [email](#email).                                                                                                                                                                                                                        |
| `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_NAME` | Sign admins in through your identity provider. See [single sign-on](#single-sign-on).                                                                                                                                                                                                        |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`                       | Take payment for paid events. See [Stripe payments](#stripe-payments).                                                                                                                                                                                                                       |
| `VITE_SENTRY_DSN`                                                  | Turns on browser error reporting. See [error tracking](error-tracking.md).                                                                                                                                                                                                                   |
| `HUIA_OTLP_TRACES_URL`                                             | Sends the Worker's traces to an OTLP/HTTP endpoint, such as `https://otel.example.org/v1/traces`: one span for each sign-in, MCP, feed and sitemap request, named by method and route. Requests carry no credentials, so the collector must accept them without.                             |
| `BETTER_AUTH_SECRET`, `AUTH_PROXY_SECRET`                          | Only to [restore a site's own secrets](#the-auth-secrets). Leave them unset to have them generated.                                                                                                                                                                                          |
| `HUIA_DISPOSABLE_STAGE`                                            | The one stage that may be destroyed. See [remove a site](#remove-a-site).                                                                                                                                                                                                                    |

The site's address is also stored as `APP_URL` on Convex, which links in emails and Stripe Checkout use. Keep it the same while checkouts are outstanding.

Alchemy manages two groups of Convex environment variables for you. Avoid editing them in the Convex dashboard unless you are [replacing a leaked secret](#replace-a-leaked-secret):

- **`APP_URL` and configured integrations** (each email, single sign-on and Stripe setting that has a value). Any deploy that pushes the backend writes them again, and removes any whose setting you removed. If a variable was already set on the deployment by hand, the first deploy that names it refuses to replace that value.
- **Auth secrets** (`BETTER_AUTH_SECRET`, `AUTH_PROXY_SECRET` and `JWKS`). These are made once: a deploy stops if an auth secret has changed, and stores `JWKS` again if it is missing.

Every other Convex variable is left alone, so any setting you would rather keep out of `.env` can be set in the Convex dashboard instead, under **Settings › Environment variables**.

## Email

Huia sends confirmations, tickets, campaigns and verification codes through Resend.

1. In Resend, add the domain you will send from and add the DNS records it shows. Wait until Resend verifies them.
2. Create an API key with full access.
3. Set `RESEND_API_KEY` and `EMAIL_FROM`, then deploy.
4. To show delivery status on campaigns, add a webhook in Resend for the `email.*` events at `https://<deployment>.convex.site/webhooks/resend`, set `RESEND_WEBHOOK_SECRET` to its signing secret, then deploy.

## Single sign-on

Huia can sign admins in through any OpenID Connect provider. Here is how to set it up with Authentik:

1. In Authentik, create an **OAuth2/OpenID Provider** ([guide](https://docs.goauthentik.io/add-secure-apps/providers/oauth2/)) and an application that uses it.
2. Set the redirect URI to `https://<your hostname>/api/auth/callback/oidc` and keep the `openid`, `profile` and `email` scopes.
3. Configure Authentik to send `email_verified: true` for addresses you trust ([how](https://docs.goauthentik.io/add-secure-apps/providers/oauth2/verify-email-address)). By default it sends `false`, and Huia never links an unverified email to an admin.
4. Add these settings to `.env`, then deploy:

| Setting              | Purpose                                                                  |
| -------------------- | ------------------------------------------------------------------------ |
| `OIDC_ISSUER`        | Issuer URL. Huia reads `.well-known/openid-configuration` beneath it.    |
| `OIDC_CLIENT_ID`     | Client ID.                                                               |
| `OIDC_CLIENT_SECRET` | Client secret. Leave it unset for a public client, which uses PKCE only. |
| `OIDC_NAME`          | Name on the button, as in "Continue with Authentik". Defaults to "SSO".  |

Once deployed, the sign-in page shows a button for your provider. Anyone whose verified email matches an admin signs in as that admin; everyone else lands on the holding screen until an admin grants them access.

## Stripe payments

Paid events take payment through Stripe. Create the restricted key and the webhook destination by hand, as [Stripe operations](stripe-operations.md) describes, then set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` and deploy.

## Update and go back

Before updating, note the commit the site currently runs so you can go back if needed. Pull the latest version, build the Worker locally to catch problems early, and deploy:

```sh
git rev-parse HEAD
git checkout main
git pull
pnpm install
pnpm check:worker
pnpm alchemy state bootstrap
pnpm alchemy deploy --stage production
```

Two commands here guard against avoidable failures:

- `pnpm check:worker` builds the Worker on your machine first. Because a deploy pushes the backend before it builds the Worker, catching a build failure locally means nothing on the live site changes.
- `state bootstrap` brings the state store up to date when the new version has a newer Alchemy, and otherwise changes nothing. If other Alchemy projects share the store, they may then need a newer Alchemy too.

Finish by [checking the site](#check-the-site).

To go back, run `git checkout <commit>` with the commit you noted, then repeat the commands from `pnpm install`. Two things can stop a rollback, and both leave the site running on the version it had:

- The newer version stored data that the earlier one does not accept, so the backend push fails.
- The newer version updated the state store, and the earlier version's Alchemy will not use it.

In either case, return to `main` and update once the problem is fixed there. If the Worker upload fails after the backend push, the earlier Worker keeps serving the site against the new backend until you deploy again.

When investigating a problem, check the Worker's logs in the Cloudflare dashboard (see [error tracking](error-tracking.md) for what the messages mean) and the backend's logs in the Convex dashboard under **Logs**.

## The auth secrets

Each deployment uses two generated secrets:

- `BETTER_AUTH_SECRET` signs sessions and encrypts the signing keys stored in `JWKS` on Convex.
- `AUTH_PROXY_SECRET` lets Convex trust the visitor address the Worker forwards, which rate-limits sign-in and verification code emails. The Worker gets the same value as `HUIA_AUTH_PROXY_SECRET`.

```mermaid
flowchart LR
    subgraph Worker["Cloudflare Worker"]
        WPS["HUIA_AUTH_PROXY_SECRET"]
    end

    subgraph Convex["Convex Cloud"]
        APS["AUTH_PROXY_SECRET"]
        BAS["BETTER_AUTH_SECRET"]
        JWKS["JWKS signing keys"]
    end

    WPS <-->|"same value"| APS
    BAS -->|"encrypts"| JWKS
```

A deploy that would change either secret stops before changing anything.

### Recover a lost state store

If the state store is lost, the site keeps running, but the next deploy stops with `OwnedBySomeoneElse`, because Alchemy no longer recognises the site as its own.

An error reading the store does not mean it is lost. If Alchemy says the store is newer than it supports, update Huia's Alchemy instead; if it reports a sign-in or permission error, [connect your accounts](#3-connect-your-accounts) again.

Once you are sure the store is lost for good, do this once for all stages. If the Worker `alchemy-state-store` still exists, first agree with everyone whose Alchemy projects share the store, because removing it deletes every project's record and each will need recovering too. Then remove what is left with `pnpm alchemy state teardown --backend cloudflare`. Finally, run `pnpm alchemy state bootstrap`.

Then, for each stage:

1. Put the settings the site was last deployed with in `.env`.
2. Copy `BETTER_AUTH_SECRET` and `AUTH_PROXY_SECRET` from the Convex dashboard, under **Settings › Environment variables**, into `.env`. Without them the deploy stops and changes nothing.
3. Run `pnpm alchemy deploy --stage production --adopt`, which takes over the existing project, deployment and Worker again. Use `--adopt` only here.
4. [Check the site](#check-the-site), then remove both secrets from `.env`.

### Replace a leaked secret

**`AUTH_PROXY_SECRET`:** generate a new value with `openssl rand -hex 32`, set it in the Convex dashboard, put the same value in `.env`, deploy, and then remove it from `.env`. Verification codes fail until the deploy finishes.

**`BETTER_AUTH_SECRET`:** because this secret also encrypts the signing keys, they must be replaced alongside it. Everyone is signed out, and sign-in fails until the final step:

1. In the Convex dashboard, set `BETTER_AUTH_SECRET` to the output of `openssl rand -hex 32`, and delete `JWKS`.
2. Under **Functions**, run `authKeys:rotateKeys` with `{}`.
3. Put the same `BETTER_AUTH_SECRET` in `.env`, then deploy. The deploy stores the new keys in `JWKS`.
4. Sign in to check, then remove the secret from `.env`.

## Remove a site

> **This deletes the site's data for good.** Export anything you need first.

A deploy refuses to delete or replace the Convex project, its deployment or the auth secrets. To remove a stage, mark it as disposable, deploy once to lift that guard for it, then destroy it:

```sh
HUIA_DISPOSABLE_STAGE=test pnpm alchemy deploy --stage test
pnpm alchemy destroy --stage test
```

`HUIA_DISPOSABLE_STAGE` names one stage, so a value left in `.env` cannot expose another. To keep a test site off the real site's domain and secrets, put its settings in `.env.test` and add `--env-file .env.test` to its `plan`, `deploy` and `destroy` commands.

To tear down the entire setup, destroy every stage first, then:

1. Run `pnpm alchemy state list --recursive`. If it still lists a `Huia` stage, destroy that first: without its record, Alchemy cannot.
2. Keep the state store if any other project in the account uses Alchemy. Only if you are sure none does, and the last command succeeded and listed nothing, delete the store and its two keys:

   ```sh
   pnpm alchemy state teardown --backend cloudflare
   ```

3. If no other project uses them, remove the tokens from this machine with `pnpm alchemy profile edit --remove Cloudflare --remove Convex`, then delete them in the Cloudflare and Convex dashboards.
4. Delete what you made by hand: the Resend and Stripe webhooks and API keys, and the application in your identity provider.

## Deploy from CI

In CI, where there is no local Alchemy profile, pass your credentials as environment variables (`CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` and `CONVEX_ACCESS_TOKEN`, using the [same permissions](#3-connect-your-accounts)) and add `--yes` to the deploy command. When these variables are set, Alchemy uses them even if a profile exists.

Set `DO_NOT_TRACK=1` to turn off usage data, and give CI every one of the site's [settings](#settings).

## Deploying with an AI agent

If you hand this guide to an AI agent to deploy Huia on your behalf, do four things yourself:

1. Create the tokens and [connect the accounts](#3-connect-your-accounts).
2. Put secrets in `.env`.
3. Approve each `deploy`, `destroy` and `state teardown`.
4. [Create the first admin](#6-create-the-first-admin).

Never paste a token, secret or password into chat, and tell the agent never to ask for one.

An agent's terminal cannot answer Alchemy's approval prompts, so have it show you what will change and wait for your approval before running the command with `--yes`:

- For a `deploy`, ask for the output of `plan` with the same flags.
- For a `destroy`, ask for its output with `--dry-run`.
- For a `state teardown`, ask for the output of `pnpm alchemy state list --recursive`, and remember that it deletes the record of every stage and of every other Alchemy project that shares the store.
