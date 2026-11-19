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

## Why

I ran events for WaiMUN, Waikato Model United Nations, with about 120 students at each. To save money, I sent our emails from TypeScript scripts. Registrations lived in a spreadsheet full of formulas. I made the badges in Affinity Publisher. The scripts needed a coding background, the formulas were complicated, and only I knew Affinity Publisher, so nobody else on the team could take any of it over. At check-in, the team searched the spreadsheet for each name, one misclick away from checking in the wrong person.

I built our website too, with my own form builder and Stripe payments. It worked, but I never trusted it. I worried that a payment would go through and the ticket would never be confirmed. Most student organisations can't build that, so they pay an event platform or fall back to payment links and bank transfers.

Price mattered most. Even with sponsors, we charged students about $40 a ticket. Mailchimp, Adobe or an all-in-one platform like Eventbrite would have pushed that price up.

Every registration meant a lot to us. These were students giving up a weekend for an academic debate event, and some drove an hour to get there.

Huia puts it all in one place that anyone on the team can use. It runs on a $5 server. Beyond that, each ticket costs [Stripe's card fee](https://stripe.com/nz/pricing), and email costs cents.

## What it does

- Public pages for the organisation and each event, with your branding, a map, and links to your terms, privacy, and refund policies
- Registration forms with your own questions, paid checkout through Stripe with discount codes, and several registrations on one email when an event allows it, such as a parent registering two children
- Limits on places, with each paid checkout holding its place until it finishes, expires, or is cancelled
- A waitlist people can join before registration opens or when an event is full, then one email each when registration opens or a place frees
- Allowlist-only events that check against an endpoint you run after an emailed verification code
- A confirmation email and private ticket page with the dates ready to add to a calendar
- Refunds when a payment cannot be fulfilled. A dispute suspends the ticket, a loss voids it, and once the disputes are won an admin can restore or void it
- Spreadsheet import for participants and waitlist entries
- Email campaigns to participants with delivery status, sent now or scheduled for later, with an admin able to send a scheduled campaign early
- Badges designed in the browser with the organisation logo, accent colour, and sponsor logos, printed for everyone or reprinted one at a time
- Tickets with a QR code that changes every 30 seconds for check-in at the door by camera or by hand, with undo
- Team notifications to Discord, Pushover, or email verified with a code for admin-chosen updates (new registrations, check-in, payments, disputes, refunds, the waitlist, campaigns, and event changes), leaving out the email address, participant field answers, and the ticket link
