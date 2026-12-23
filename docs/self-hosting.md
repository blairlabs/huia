# Run Huia on your own server

You need a Linux machine with Docker support, 1 GB of memory, and either a domain you can point at it or a domain on Cloudflare. A $5 VPS is enough. Huia keeps its data in [Convex Cloud](https://www.convex.dev), so the server holds no database.

## Install

The image is private while Huia is in beta, so the server logs in to GitHub's registry first.

1. Create a classic GitHub token with the `read:packages` and `repo` scopes: [new token](https://github.com/settings/tokens/new?scopes=read:packages,repo&description=Huia%20server).
2. Copy [`deploy/install.sh`](../deploy/install.sh) to the server. If Docker is missing, the script installs it from Docker's apt repository on Debian or Ubuntu, after checking the repository key against Docker's published fingerprint. On any other distribution, [install Docker Engine](https://docs.docker.com/engine/install/) first.
3. Log in to GitHub's registry:

   ```sh
   sudo docker login ghcr.io -u <your GitHub username>
   ```

   Paste the token as the password. If Docker is not installed yet, run the script in the next step once, let it install Docker, and log in when it asks.

4. Run the script with the release you want:

   ```sh
   sudo bash install.sh v0.1.0
   ```

The script pulls the image, records its digest as the installed release, writes `/usr/local/bin/huia`, and starts `huia setup`. Run `huia` with `sudo`, because it drives Docker. The server never clones this repository: the command, the Compose files and the backend code all come from the image. The image carries its own Bun runtime, so the server needs nothing beyond Docker to run it.

## Setup

`sudo huia setup` asks one question at a time, so run it, and `huia update`, in a terminal. Stop it at any point and run it again; it continues from the last finished step. Name a step to run it again, for example `huia setup stripe`.

Only one `huia setup` or `huia update` can run on a server at a time. A second one stops straight away and says which is running. If your SSH session drops, `huia setup` stops; run it again to continue.

| Step             | What it does                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `site`           | Asks how people reach the server. **Domain**: Caddy listens on ports 80 and 443 and gets the certificate. **Cloudflare Tunnel**: for a machine with no open inbound ports. Paste a [Cloudflare API token](https://dash.cloudflare.com/profile/api-tokens) with Account › Cloudflare Tunnel › Edit, Zone › Zone › Read and Zone › DNS › Edit; setup creates the tunnel and its DNS record and does not keep the token. |
| `convex`         | Signs in to Convex with a device code ([create an account](https://dashboard.convex.dev) if you have none), creates a project and its production deployment, and saves a deploy key.                                                                                                                                                                                                                                  |
| `backend`        | Sets `APP_URL` and a random `BETTER_AUTH_SECRET` on Convex, then deploys the backend from the image.                                                                                                                                                                                                                                                                                                                  |
| `admin`          | Creates the first Admin with an email and password. The password is not stored on the server.                                                                                                                                                                                                                                                                                                                         |
| `start`          | Starts Huia and Caddy or the tunnel, then waits until the site loads over HTTPS. With a domain, it first checks that the A record points at this machine.                                                                                                                                                                                                                                                             |
| `sign-in`        | Optional. Connects an OpenID Connect provider such as Authentik. See below.                                                                                                                                                                                                                                                                                                                                           |
| `stripe`         | Optional. Paste a [restricted key](https://dashboard.stripe.com/apikeys/create) with the permissions setup prints. Setup creates the webhook at the API version and events in [Stripe operations](stripe-operations.md).                                                                                                                                                                                              |
| `email`          | Optional. Paste a [Resend API key](https://resend.com/api-keys) with full access and a sender address. Setup adds the domain, prints its DNS records and waits until Resend verifies them.                                                                                                                                                                                                                            |
| `error-tracking` | Optional. Explains what the browser sends, then turns on reporting. See [error tracking](error-tracking.md).                                                                                                                                                                                                                                                                                                          |

Nobody can create an account on the sign-in page. Admins are the person setup creates, and people an Admin grants on **Access** after they sign in with single sign-on.

## Single sign-on

Huia signs Admins in through any OpenID Connect provider. With Authentik:

1. In Authentik, create an **OAuth2/OpenID Provider** ([guide](https://docs.goauthentik.io/add-secure-apps/providers/oauth2/)) and an application that uses it.
2. Set the redirect URI to `https://<your hostname>/api/auth/callback/oidc` and keep the `openid`, `profile` and `email` scopes.
3. Make Authentik send `email_verified: true` for addresses you trust ([how](https://docs.goauthentik.io/add-secure-apps/providers/oauth2/verify-email-address)). By default it sends `false`, and Huia never links an unverified email to an Admin.
4. Run `sudo huia setup sign-in` and enter the provider's issuer URL, such as `https://sso.example.org/application/o/huia/`, its client ID, and its client secret.

The sign-in page then shows a button for the provider. Someone whose verified email matches an Admin signs in as that Admin. Anyone else lands on the holding screen until an Admin grants them access.

These Convex environment variables hold the settings, so you can also set them with `npx convex env set`:

| Variable             | Purpose                                                                  |
| -------------------- | ------------------------------------------------------------------------ |
| `OIDC_ISSUER`        | Issuer URL. Huia reads `.well-known/openid-configuration` beneath it.    |
| `OIDC_CLIENT_ID`     | Client ID.                                                               |
| `OIDC_CLIENT_SECRET` | Client secret. Leave it unset for a public client, which uses PKCE only. |
| `OIDC_NAME`          | Name on the button, as in "Continue with Authentik". Defaults to "SSO".  |

`AUTHENTIK_ISSUER` and `AUTHENTIK_CLIENT_ID` still work in place of the first two.

Sign-in also needs two random values of at least 32 characters on the Convex deployment: `BETTER_AUTH_SECRET`, which signs sessions, and `AUTH_PROXY_SECRET`, which the web container also gets as `HUIA_AUTH_PROXY_SECRET` so Convex can trust the client address it forwards to rate-limit sign-in and Verification code emails. `huia setup` sets both. On a deployment set up by hand, run `openssl rand -hex 32 | npx convex env set BETTER_AUTH_SECRET`, do the same for `AUTH_PROXY_SECRET`, and give the container the same proxy value. Without them, sign-in refuses to start. If the container's `HUIA_AUTH_PROXY_SECRET` is missing or doesn't match, Convex refuses every Verification code request, so public registration, waitlist and checkout stop working until it matches.

## Day to day

| Command             | Does                                                                                                                                                        |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `huia version`      | Shows the installed release and whether a newer one exists.                                                                                                 |
| `huia update [tag]` | Pulls the release, deploys its backend, and only then moves the container to it. If the backend deploy fails, the site keeps running the release it was on. |
| `huia logs`         | Shows the last 100 lines of each container's log and follows it. Name a service (`huia`, `caddy` or `cloudflared`), and use `--tail <n>` or `--no-follow`.  |
| `huia setup <step>` | Runs one setup step again, for example to change the Stripe key.                                                                                            |

## What is on the server

```text
/srv/huia
├── .env              settings and the Convex deploy key (mode 600)
├── progress          the setup steps already finished
├── release           the installed release, as tag@digest
├── lock              stops two commands changing the server at once; leave it in place
├── huia/             compose.yaml and .env for the web container
├── caddy/            compose.yaml, Caddyfile, .env and certificates (domain only)
└── cloudflared/      compose.yaml and .env with the tunnel token (tunnel only)
```

Each directory is a Compose project on a shared `proxy` network. If you already run Caddy and a tunnel in that layout, copy `deploy/huia` into your own infrastructure repository instead and route traffic to `huia:3000`. Sign-in and Verification code limits count each visitor by address. Huia reads `X-Forwarded-For` only when the connection comes from a private, loopback or Cloud Run front-end (`169.254.0.0/16`) address, and then takes its last entry as the delivering address. It reads `CF-Connecting-IP` when that delivering address is private or loopback, and otherwise only when the request carries an `x-huia-proxy-secret` header equal to the container's `HUIA_AUTH_PROXY_SECRET`. Without it, the delivering address counts, so a forged header from a direct visitor has no effect.

A proxy on a public address, such as a Cloudflare Worker in front of the container, must send that header on every request with the same secret as `HUIA_AUTH_PROXY_SECRET`. When it doesn't, or the value differs, `CF-Connecting-IP` is ignored and every visitor shares the proxy's address in the sign-in and Verification code limits, so one busy visitor uses up the allowance for everyone.

The bundled Caddyfile still strips `CF-Connecting-IP` with `header_up -Cf-Connecting-Ip`, and a Cloudflare tunnel should route straight to `huia:3000`, as the bundled tunnel does.

## Container environment

The image reads these when it starts, so one image serves every deployment.

| Variable                 | Purpose                                                              |
| ------------------------ | -------------------------------------------------------------------- |
| `VITE_APP_URL`           | The public HTTPS origin, such as `https://events.example.org`.       |
| `VITE_CONVEX_URL`        | The deployment's `.convex.cloud` URL.                                |
| `VITE_CONVEX_SITE_URL`   | The deployment's `.convex.site` URL. Sign-in requests are sent here. |
| `VITE_SENTRY_DSN`        | Optional. Turns on browser error reporting.                          |
| `HUIA_AUTH_PROXY_SECRET` | Must match `AUTH_PROXY_SECRET` on Convex. Never sent to the browser. |
