# Lectern

Event registration and ticketing for organisations.

## Conventions

Prose and UI copy use British "organisation". Code identifiers use US "organization" to match WorkOS, Stripe, and the `organizations` table.

## Language

### Organisations and people

**Organisation**:
The group that runs Events and owns branding participants see on Ticket and public pages.
_Avoid_: Org (in prose), organization (in prose), account, tenant, workspace

**Membership**:
A user's place in an Organisation, with a role of owner or member and a status of pending, active, or inactive. Only an active Membership grants access, and owner-only actions need an owner.
_Avoid_: Seat, team member, admin (owner is the role)

**Organiser**:
A user with an active Membership, acting for their Organisation in the dashboard.
_Avoid_: Admin, host, staff

**Branding**:
An Organisation's icon, logo, and accent colour. The icon is the small square mark beside the Organisation's name; the logo and accent colour appear on badges.
_Avoid_: Theme, brand kit

**Public Page**:
A page anyone can view without signing in: the Organisation page listing its public Events, and each public Event's page with its registration or waitlist form. Every status except Draft is public.
_Avoid_: Landing page, storefront

### Events and registration

**Event**:
A dated gathering run by an Organisation that people can register for. An Event is all-day and spans its start through end dates inclusive (a single day when only the start is set); it has no start date until one is set.
_Avoid_: Meeting, listing

**Draft**:
An Event status. A draft Event is visible only to Organisers.
_Avoid_: Unpublished, hidden

**Waitlist**:
An Event status. A waitlist Event has a Public Page where people join its Waitlist instead of registering. It can only move to Accepting registrations.
_Avoid_: Pre-registration, interest list

**Accepting registrations**:
An Event status. The Event has a Public Page and accepts new Registrations. Moving an Event here emails everyone on its Waitlist.
_Avoid_: Published, live, registration open, sales open

**Closed**:
An Event status. The Event keeps its Public Page but accepts no new Registrations. It can reopen to Accepting registrations.
_Avoid_: Ended, archived, unpublished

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
An extra question an Organiser adds to an Event's registration form: text, long text, select, or checkbox. An archived field is hidden from new Registrations but keeps its existing answers. Each answer stores the field's label and type as they were at registration.
_Avoid_: Custom field, registration field, form field, question

### Payment

**Ticket price**:
The amount an Event charges per Registration. Zero means the Event is free.
_Avoid_: Fee, cost

**Discount Code**:
A code that reduces an Event's ticket price by a percentage, by a fixed amount, or to free. An Organiser can deactivate it or cap how many times it can be used.
_Avoid_: Coupon, promo code, voucher

**Checkout**:
A pending paid Registration while the Participant pays. A Checkout is pending, completed, or expired; it expires if payment does not finish in time, and completing it creates the Registration. Free Registrations skip Checkout.
_Avoid_: Order, cart, payment

### Attendance

**Ticket**:
Proof of attendance for a registered participant, accessed via a private link.
_Avoid_: Pass, badge (badge is a printable)

**Rolling QR code**:
The QR code on a Ticket. It changes every 30 seconds, so a screenshot stops working.
_Avoid_: Static QR, barcode

**Check-in**:
An Organiser marking a Ticket as attended, by scanning its Rolling QR code or by hand. An Organiser can undo a Check-in.
_Avoid_: Scan (the act), redeem, admit

### Printables

**Printable**:
A document an Organiser prints for an Event's Participants. Badges are the only kind so far.
_Avoid_: Print, export

**Badge**:
A Printable name tag for one Participant, tiled onto a paper sheet with others.
_Avoid_: Name tag, lanyard, Ticket

**Badge Template**:
An Event's badge design: sheet layout, badge size, text lines, logos, and accent. Each text line pulls Participant details such as name or email.
_Avoid_: Badge config, layout

**Sponsor**:
A third party whose logo an Organiser adds to an Event's badges.
_Avoid_: Partner, supporter

### Communications

**Campaign**:
An email an owner sends to an Event's Participants, now or at a scheduled time. A scheduled Campaign can also be sent immediately instead of waiting for its scheduled time. Every Registration gets its own personalised copy, so a parent who registered two children gets one email per child. Campaigns are service messages about an Event the Participant registered (and often paid) for, so there is no unsubscribe; a Draft Event cannot send them. The Waitlist email is separate and goes to Waitlist Entries, not Participants.
_Avoid_: Broadcast, newsletter, mailing list, marketing email

## Relationships

- An **Organisation** has many **Memberships** and many **Events**.
- An **Event** has many **Participant Fields**, **Discount Codes**, **Checkouts**, **Registrations**, and **Waitlist Entries**, and at most one **Badge Template**.
- A **Registration** belongs to one **Participant** and has one **Ticket**.
- A completed **Checkout** creates one **Registration**.
- A **Check-in** records which **Membership** checked the **Ticket** in.
