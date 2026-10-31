# Lectern

Event registration and ticketing for one organisation.

## Conventions

Prose and UI copy use British "organisation". Code identifiers use US "organization" (or `org`) to match the `organizations` table.

## Language

### The organisation and people

**Organisation**:
The single group this deployment runs, such as a club or society. Its name, icon, logo, accent colour, description, and policy links are the branding participants see on the Organisation page, Events, Tickets, and emails. There is exactly one.
_Avoid_: Organisation, tenant, workspace, account

**Membership**:
A person's place in the Organisation. Every Membership is an **admin**; there is no second role. A Membership is active or inactive. Only an active Membership grants access, and revoking sets it inactive so earlier check-ins still resolve.
_Avoid_: Seat, team member, owner, role

**Admin**:
A person with an active Membership. Admins manage Events, settings, and access.
_Avoid_: Organiser, owner, host, staff

**Access**:
The list of people who have signed in, and whether each is an admin. An admin grants or revokes it on the Access screen. There is no email invite, and the last admin cannot be revoked.

**Branding**:
The Organisation's icon, logo, and accent colour. The icon is the small square mark beside the Organisation's name; the logo and accent colour appear on badges.
_Avoid_: Theme, brand kit

**Policy links**:
Three optional https URLs on the Organisation: event terms, privacy policy, and refund policy. Empty hides that link. Lectern does not render the policy body; public pages open the Organisation's own pages in a new tab, and a paid Checkout shows the refund policy beside the price and on Stripe's payment page.

**Time zone**:
The Organisation's IANA time zone. It decides when "today" begins for the public Events list and how scheduled and sent times are shown. It does not change Event dates: those are all-day calendar days.
_Avoid_: Locale, region, timezone

**Organisation page**:
The page at `/` anyone can view without signing in: the Organisation's name, description, policy links, and its public Events.
_Avoid_: Landing page, storefront, home page

**Public page**:
An Event's page anyone can view without signing in, at `/events/$event`, with its registration or waitlist form. Every status except Draft is public.
_Avoid_: Listing

### Events and registration

**Event**:
A dated gathering run by the Organisation that people can register for, at `/events/$event`. An Event is all-day and spans its start through end dates inclusive (a single day when only the start is set); it has no start date until one is set. Slugs are unique across the site.
_Avoid_: Meeting, listing

**Location**:
An optional place for an Event: a name plus the map coordinates to show on its Public page.
_Avoid_: Venue, address

**Draft**:
An Event status. A draft Event is visible only to Admins.
_Avoid_: Unpublished, hidden

**Waitlist**:
An Event status. A waitlist Event has a Public page where people join its Waitlist instead of registering. It can only move to Accepting registrations.
_Avoid_: Pre-registration, interest list

**Accepting registrations**:
An Event status. The Event has a Public page and accepts new Registrations. Moving an Event here emails everyone on its Waitlist.
_Avoid_: Published, live, registration open, sales open

**Closed**:
An Event status. The Event keeps its Public page but accepts no new Registrations. It can reopen to Accepting registrations.
_Avoid_: Ended, archived, unpublished

**Capacity**:
The most Participants an Event will register. Unlimited by default; when limited, registration stops once it is reached. Paid Checkouts in progress hold their spot against it.
_Avoid_: Limit, quota, maximum attendees

**Full**:
An Event whose Capacity is reached. Its Public page says so and accepts no new Registrations, though an Admin frees a spot immediately by deleting a Registration.
_Avoid_: Sold out, at capacity, closed

**Waitlist Entry**:
A person's name and email on an Event's Waitlist, to be emailed once when the Event starts accepting registrations. Emails are unique per Event. A Waitlist Entry is not a Registration.
_Avoid_: Signup, lead, subscriber

**Participant**:
A person registered for an Event, with a name and an email.
_Avoid_: Attendee, registrant, guest

**Registration**:
The record that a Participant signed up for an Event, holding their name, email, and Participant Field answers. An Event either allows one Registration per email or, when its Registration settings allow it, several, such as a parent registering two children under one email. Each Registration has one Ticket and its own confirmation email.
_Avoid_: Signup, booking, order

**Participant Field**:
An extra detail an Event keeps for each Registration: text, long text, select, checkbox, or country. A Participant fills it in on the registration form, unless it is admin-only: then only Admins set it, per Registration or by CSV import matched on Registration ID, and it never appears on the registration form or the Ticket. A country answer is an ISO 3166-1 alpha-2 code shown as the country's name and flag. An archived field is hidden from new Registrations but keeps its existing answers. Each answer stores the field's label and type as they were at registration.
_Avoid_: Custom field, registration field, form field, question

### Payment

**Ticket price**:
The amount an Event charges per Registration. Zero means the Event is free.
_Avoid_: Fee, cost

**Discount Code**:
A code that reduces an Event's ticket price by a percentage, by a fixed amount, or to free. An Admin can deactivate it, cap how many times it can be used, or restrict it to a validity window.
_Avoid_: Coupon, promo code, voucher

**Checkout**:
A pending paid Registration while the Participant pays. A Checkout is pending, completed, expired, or refunded; it expires if payment does not finish in time, and completing it creates the Registration. A payment that arrives after the Event fills up is refunded in full instead. Free Registrations skip Checkout. Payments go to the one Stripe account that owns `STRIPE_SECRET_KEY`.
_Avoid_: Order, cart, payment

**Seat hold**:
The spot a pending Checkout keeps for its Participant, so two people cannot pay for the same last place. The hold ends when the Checkout completes, expires, is cancelled, or pays for an Event that has since filled up, in which case the payment is refunded in full.
_Avoid_: Reservation, lock, pending ticket

### Attendance

**Ticket**:
Proof of attendance for a registered participant, accessed via a private link at `/t/$token`.
_Avoid_: Pass, badge (badge is a printable)

**Rolling QR code**:
The QR code on a Ticket. It changes every 30 seconds, so a screenshot stops working.
_Avoid_: Static QR, barcode

**Check-in**:
An Admin marking a Ticket as attended, by scanning its Rolling QR code or by hand. An Admin can undo a Check-in.
_Avoid_: Scan (the act), redeem, admit

### Printables

**Printable**:
A document an Admin prints for an Event's Participants, one per Registration. The kinds are Badges, Placards, and Table tents.
_Avoid_: Print, export

**Badge**:
A Printable name tag for one Participant, tiled onto a paper sheet with others.
_Avoid_: Name tag, lanyard, Ticket

**Placard**:
A Printable that fills one A4 landscape sheet, unfolded.
_Avoid_: Sign, poster

**Table tent**:
A Printable printed on one sheet and folded in half to stand on a table: A3 folds to A4, A4 folds to A5. The top half prints upside down so both sides read upright.
_Avoid_: Tent card, name plate

**Printable Template**:
A named design an Admin saves for an Event, of one kind of Printable: sheet layout, size, Lines, logos, and accent. An Event can have many, including several of the same kind, and a duplicate shares the original's Sponsor logos.
_Avoid_: Badge config, layout

**Line**:
One ordered item on a Printable Template, placed at the top, middle, or bottom and aligned left, centre, or right. A text Line pulls Participant details such as name, email, or a Participant Field into styled text. A Country flag Line prints the flag from a country Participant Field at a set height, and is left out for a Participant with no country.
_Avoid_: Row, element, block

**Sponsor**:
A third party whose logo an Admin adds to an Event's Printables.
_Avoid_: Partner, supporter

### Communications

**Campaign**:
An email an Admin sends to an Event's Participants, now or at a scheduled time. A scheduled Campaign can also be sent immediately instead of waiting for its scheduled time. Every Registration gets its own personalised copy, so a parent who registered two children gets one email per child. Campaigns are service messages about an Event the Participant registered (and often paid) for, so there is no unsubscribe; a Draft Event cannot send them. The Waitlist email is separate and goes to Waitlist Entries, not Participants.
_Avoid_: Broadcast, newsletter, mailing list, marketing email

**Notification**:
A destination an Admin connects on Settings → Notifications. Each Notification has a channel, its connection details, and the events it reports, such as a registration, check-in, payment, Campaign, or Event change. The message carries only the safe facts for that event and never includes an email address, Participant Field answer, or Ticket link.
_Avoid_: Webhook, integration, alert, bot

**Notification channel**:
The service a Notification delivers through. Discord webhooks and Pushover are supported; email is not a channel yet.

## Relationships

- The **Organisation** has many **Memberships**, many **Events**, and many **Notifications**.
- An **Event** has a **Capacity**, and a pending **Checkout** holds a seat against it.
- An **Event** has many **Participant Fields**, **Discount Codes**, **Checkouts**, **Registrations**, and **Waitlist Entries**, and many **Printable Templates**.
- A **Registration** belongs to one **Participant** and has one **Ticket**.
- A completed **Checkout** creates one **Registration**.
- A **Check-in** records which **Membership** checked the **Ticket** in.
