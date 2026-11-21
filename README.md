<div align="center">

<a href="https://huia.app"><img src="./public/icon-512.png" width="80" height="80" alt="Huia" /></a>

# Huia

Event registration and ticketing for your organisation.

[huia.app](https://huia.app)

</div>

![Huia's dark-mode dashboard showing registrations and upcoming events](docs/assets/huia-dashboard-dark.png)

## Get running

Install Node.js 24 or later and pnpm, then:

```bash
pnpm install
pnpm dev
pnpm db:seed
```

To run it for your organisation, see [Run Huia on your own server](docs/self-hosting.md).

## Why

I ran events for WaiMUN, Waikato Model United Nations, with about 120 students at each. To save money, I sent our emails from TypeScript scripts. Registrations lived in a spreadsheet full of formulas. I made the badges in Affinity Publisher. The scripts needed a coding background, the formulas were complicated, and only I knew Affinity Publisher, so nobody else on the team could take any of it over. At check-in, the team searched the spreadsheet for each name, one misclick away from checking in the wrong person.

I built our website too, with my own form builder and Stripe payments. It worked, but I never trusted it. I worried that a payment would go through and the ticket would never be confirmed. Most student organisations can't build that, so they pay an event platform or fall back to payment links and bank transfers.

Price mattered most. Even with sponsors, we charged students about $40 a ticket. Mailchimp, Adobe or an all-in-one platform like Eventbrite would have pushed that price up.

Every registration meant a lot to us. These were students giving up a weekend for an academic debate event, and some drove an hour to get there.

Huia puts it all in one place that anyone on the team can use. It runs on a $5 server. Beyond that, each ticket costs [Stripe's card fee](https://stripe.com/nz/pricing), and email costs cents.

## What it does

- Branded public pages for your organisation and events, with policy links and maps on event pages
- Registration forms with your own questions, and paid checkout through Stripe with discount codes
- A place limit on the event, and a waitlist before registration opens or when the event is full
- Allowlist-only events, where an endpoint you run decides who may register or join the waitlist
- A confirmation email and a private ticket page, with dates you can add straight to a calendar
- Refunds when a payment cannot be fulfilled, and disputes that can suspend or void the ticket
- Spreadsheet import for participants and waitlist entries, including answers for participant rows
- Email campaigns to participants, sent now or scheduled for later, with delivery status on each
- Badges you design in the browser, printed for everyone or reprinted for one person at a time
- Tickets with a QR code that changes every 30 seconds, scanned at the door to check someone in
- Discord, Pushover, or email messages as people register, pay, or check in, so the team sees them

## Licence

Huia is released under the [MIT licence](LICENSE).

Want to help? Read [CONTRIBUTING.md](CONTRIBUTING.md) first.
