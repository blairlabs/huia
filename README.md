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

I ran events for WaiMUN, Waikato Model United Nations, with about 120 students at each. To save money, I sent our emails from TypeScript scripts. Registrations lived in a spreadsheet full of formulas, so each fact was entered once and the rest derived from it. I made the badges in Affinity Publisher. The scripts needed a coding background, the formulas were complicated, and only I knew Affinity Publisher, so nobody else on the team could take any of it over. At check-in, the team searched the spreadsheet for each name and hoped nobody had deleted a column.

I built our website too, with my own form builder and Stripe payments. It worked, but I never trusted it. I worried that a payment would go through and the ticket would never be confirmed. Most student organisations can't build that, so they pay an event platform or fall back to payment links and bank transfers.

Price mattered most. Even with sponsors, we charged students about $40 a ticket. Mailchimp, Adobe or an all-in-one platform like Eventbrite would have pushed that price up.

Every registration meant a lot to us. These were students giving up a weekend for an academic debate event, and some drove an hour to get there.

Lectern puts it all in one place that anyone on the team can use. It runs on a $5 server. Beyond that, each ticket costs [Stripe's card fee](https://stripe.com/nz/pricing), and email costs cents once [Amazon SES support](https://github.com/blairlabs/lectern/issues/184) lands.

## What it does

- Registration forms with your own questions, and paid Checkout through Stripe with Discount Codes
- Email Campaigns to participants, with delivery status
- Badges designed in the browser, printed for everyone or reprinted one at a time
- Tickets with a QR code that changes every 30 seconds, scanned at the door for Check-in
- A Discord or Pushover message for every registration, so the whole team sees each one come in

## Docs

- [Local development](docs/local-development.md): emulators, seeded accounts, the dev dataset and scripts
- [Real integrations](docs/real-integrations.md): `pnpm dev:real` with Convex cloud, Authentik, Stripe and Resend, plus their webhooks
- [Deployment](docs/deployment.md): the container and the first admin
- [Notifications](docs/notifications.md): Discord and Pushover destinations
- [CONTEXT.md](CONTEXT.md): the domain language

Banner photo by [Headway](https://unsplash.com/photos/crowd-of-people-sitting-on-chairs-inside-room-F2KRf_QfCqw) on Unsplash.
