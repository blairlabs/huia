<p align="center">
  <img src="docs/assets/banner.jpg" alt="An audience watching a talk under stage lights" width="100%" />
</p>

<div align="center">

# Lectern

Event registration and ticketing for one organisation.

</div>

> [!WARNING]
> Early days. The schema changes without migrations, and things will break.

## Get running

Install Node.js 24 or later and pnpm, then:

```bash
pnpm install
pnpm dev       # local backend, sign-in, Stripe and email, no env vars
pnpm db:seed   # load the dev dataset
```

Open the app, click **Continue**, and pick `olivia@lectern.test` to sign in as the admin.

## Why

Lectern started as a hosted product for many organisations. The deployment we wanted was one club: UOACYS, a cybersecurity club at the University of Auckland, running its own events.

A multi-tenant product was the wrong shape for that. It needed Stripe Connect, which makes Lectern a payments platform and the club a connected account. It put WorkOS in front of the club's existing Authentik login, at $125 a month for a production SSO connection.

So Lectern runs one Organisation. One Stripe account and one secret key take the payments. The club's own Authentik signs people in. Registration data stays in the club's Convex deployment.

## What it does

- Public Event pages with registration forms and custom Participant Fields
- Paid Checkout through Stripe, with Discount Codes
- A Waitlist for Events that are not yet open
- Email Campaigns with delivery status
- Tickets with a Rolling QR code that a screenshot can't reuse, and Check-in by scanner or by hand
- Printable Badges
- Discord and Pushover Notifications for registrations, payments and check-ins

## Docs

- [Local development](docs/local-development.md): emulators, seeded accounts, the dev dataset and scripts
- [Real integrations](docs/real-integrations.md): `pnpm dev:real` with Convex cloud, Authentik, Stripe and Resend, plus their webhooks
- [Deployment](docs/deployment.md): the container and the first admin
- [Notifications](docs/notifications.md): Discord and Pushover destinations
- [CONTEXT.md](CONTEXT.md): the domain language

Banner photo by [Headway](https://unsplash.com/photos/crowd-of-people-sitting-on-chairs-inside-room-F2KRf_QfCqw) on Unsplash.
