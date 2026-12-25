# Security policy

## Supported versions

Huia is in beta. Each release deploys a Cloudflare Worker paired with its Convex backend. Security fixes land on `main` and the latest tagged release. Older releases do not get backports, so deploy the latest release to stay current, as [Deploy Huia for your organisation](docs/self-hosting.md) describes.

## Reporting a vulnerability

Do not open a public GitHub issue for a security vulnerability.

Report it through [GitHub private vulnerability reporting](https://github.com/blairlabs/huia/security/advisories/new). If you cannot use GitHub advisories, email `security@huia.app`.

Include enough detail to reproduce the issue:

- The affected release tag or commit SHA, and whether you tested against a local setup or your own deployment.
- The steps, HTTP requests, or Convex function calls that trigger the bug.
- What an attacker can read, change, or bypass, and what access they need beforehand, such as an admin session or a ticket link.
- A proof of concept or patch if you have one.

## Response and disclosure

Maintenance is best-effort with no guaranteed response time. We review reports, verify whether the issue reproduces, and reply as soon as we can.

Keep the details private until a fix is out or we agree on a disclosure date. When we publish an advisory, we can credit you or leave your name out if you prefer.

## Scope

In scope for Huia:

- Authentication and session handling in Better Auth, OpenID Connect sign-in, and the `AUTH_PROXY_SECRET` check between the Worker and Convex.
- Server-side authorisation in Convex queries, mutations, and actions, including access to draft events, participant records, and admin actions.
- Public registration, waitlist, verification code, allowlist, discount code, and paid checkout flows.
- Signature and payload checks on the Stripe and Resend webhooks.
- Ticket access tokens, rolling QR code validation, and check-in state changes.
- Sensitive data leaking into browser or backend error reporting, notifications, or file uploads.
- Privilege escalation, secret handling, or unsafe defaults in the Alchemy stack, `alchemy.run.ts` and `deploy/alchemy/`.

Out of scope:

- Vulnerabilities on a specific organisation's live server, unless they come from a bug in Huia. Do not test against deployments you do not own.
- Misconfigured deployments, such as a shared `.env` file or Alchemy profile, weak admin passwords, reused `BETTER_AUTH_SECRET` or `AUTH_PROXY_SECRET` values, or unverified emails trusted by an organisation's OpenID Connect provider.
- Bugs in an organisation's own allowlist endpoint.
- Vulnerabilities in upstream services such as Convex, Stripe, Resend, Cloudflare, or Sentry. Report those to the vendor directly.
- Issues that only occur when running local development tools such as `pnpm db:seed`, `pnpm db:reset`, or the dev mailbox.
