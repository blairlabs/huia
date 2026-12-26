<div align="center">

<a href="https://huia.app"><img src="./public/icon-512.png" width="80" height="80" alt="Huia" /></a>

# Huia

Event registration and ticketing for your organisation.

[huia.app](https://huia.app)

</div>

![Huia's dark-mode dashboard showing registrations and upcoming events](docs/assets/huia-dashboard-dark.png)

## Get running

Install Node.js 24.2 or later and pnpm, then:

```bash
pnpm install
pnpm dev
pnpm db:seed
```

To run it for your organisation, see [Deploy Huia for your organisation](docs/self-hosting.md).

## Why

I ran a high school Model United Nations conference with about 120 students. To save money, I sent our emails from TypeScript scripts. Registrations lived in a spreadsheet full of formulas. I made the badges in Affinity Publisher. The scripts needed a coding background, the formulas were complicated, and only I knew Affinity Publisher, so nobody else on the team could take any of it over. At check-in, the team searched the spreadsheet for each name, one misclick away from checking in the wrong person.

I built our website too, with my own form builder and Stripe payments. It worked, but I never trusted it. I worried that a payment would go through and the ticket would never be confirmed. Most student organisations can't build that, so they pay an event platform or fall back to payment links and bank transfers.

Price mattered most. Even with sponsors, we charged students about $40 a ticket. Mailchimp, Adobe or an all-in-one platform like Eventbrite would have pushed that price up.

Every registration meant a lot to us. These were students giving up a weekend for an academic debate event, and some drove an hour to get there.

Huia puts it all in one place that anyone on the team can use. It runs on Convex and Cloudflare, with no server to look after. Each ticket costs [Stripe's card fee](https://stripe.com/nz/pricing), and email costs cents.

## What it does

- Branded public pages for your organisation and events, with policy links and maps on event pages
- Registration forms with your own questions, and paid checkout through Stripe with discount codes
- A place limit on the event, and a waitlist before registration opens or when the event is full
- Allowlist-only events, where an endpoint you run decides who may register or join the waitlist
- Confirmation emails with an .ics attachment, a private ticket page, and Google and Outlook links
- Event revenue and a payments page with search, status filters, CSV export, and links to Stripe
- Refunds when a payment cannot be fulfilled, and disputes that can suspend or void the ticket
- Spreadsheet import for participants and waitlist entries, including answers for participant rows
- Branded rich-text email campaigns to participants with scheduling, test sends, and delivery status
- Badges you design in the browser, printed for everyone or reprinted for one person at a time
- Tickets with a QR code that changes every 30 seconds, for check-in across one or more sessions
- Discord, Pushover, or email messages as people register, pay, or check in, so the team sees them
- Admin and helper roles, so helpers can check people in and reprint badges without full access
- An admin-only audit log of who changed what and when, with search, filters, and CSV export

## Licence

Huia is released under the [GNU Affero General Public License v3.0](LICENSE).

Want to help? Read [CONTRIBUTING.md](CONTRIBUTING.md) first.
