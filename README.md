<div align="center">

<a href="https://huia.app"><img src="./public/icon-512.png" width="80" height="80" alt="Huia" /></a>

# Huia

Event registration and ticketing for your organisation.

[huia.app](https://huia.app)

</div>

![Huia's dark-mode dashboard showing registrations and upcoming events](docs/assets/huia-dashboard-dark.png)

> [!WARNING]
> Early days. The schema changes without migrations, and things will break.

## Get running

Install Node.js 24 or later and pnpm, then:

```bash
pnpm install
pnpm dev       # local backend, sign-in, Stripe and email, no env vars
pnpm db:seed   # load the dev dataset
```

Open the app, click **Continue**, and pick `olivia@huia.test` to sign in as the admin.

## Why

I ran events for WaiMUN, Waikato Model United Nations, with about 120 students at each. To save money, I sent our emails from TypeScript scripts. Registrations lived in a spreadsheet full of formulas. I made the badges in Affinity Publisher. The scripts needed a coding background, the formulas were complicated, and only I knew Affinity Publisher, so nobody else on the team could take any of it over. At check-in, the team searched the spreadsheet for each name, one misclick away from checking in the wrong person.

I built our website too, with my own form builder and Stripe payments. It worked, but I never trusted it. I worried that a payment would go through and the ticket would never be confirmed. Most student organisations can't build that, so they pay an event platform or fall back to payment links and bank transfers.

Price mattered most. Even with sponsors, we charged students about $40 a ticket. Mailchimp, Adobe or an all-in-one platform like Eventbrite would have pushed that price up.

Every registration meant a lot to us. These were students giving up a weekend for an academic debate event, and some drove an hour to get there.

Huia puts it all in one place that anyone on the team can use. It runs on a $5 server. Beyond that, each ticket costs [Stripe's card fee](https://stripe.com/nz/pricing), and email costs cents.

## What it does

- Registration forms with your own questions, and paid Checkout through Stripe with Discount Codes
- Email Campaigns to participants, with delivery status
- Badges designed in the browser, printed for everyone or reprinted one at a time
- Tickets with a QR code that changes every 30 seconds, scanned at the door for Check-in
- A Discord or Pushover message for every registration, so the whole team sees each one come in
