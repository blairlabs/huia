# Huia

Event registration and ticketing for one organisation.

## Conventions

Prose and UI copy use British "organisation". Code identifiers use US "organization" (or `org`) to match the `organizations` table.

Copy uses sentence case. Capitalise glossary terms to start a sentence, heading, button, label, or status.

## Language

### The organisation and people

**Organisation**:
The single group this deployment runs, such as a club or society. Its name, icon, logo, accent colour, description, organisation links, and policy links are the branding participants see on the Organisation page, Events, Tickets, and emails. There is exactly one.
_Avoid_: tenant, workspace, account

**Membership**:
A person's place in the Organisation. Each active Membership has one role: **Admin** or **Helper**. A Membership is active or inactive. Only an active Membership grants access, and revoking sets it inactive so earlier check-ins still resolve.
_Avoid_: Seat, team member, owner

**Admin**:
A person with an active Admin Membership. Admins manage Events, settings, and Access, and can perform every Helper action.
_Avoid_: Organiser, owner, host, staff

**Helper**:
A person with an active Helper Membership. Helpers can view non-Draft Events, perform and undo Check-in, look up participants, and reprint a Badge at the door.
_Avoid_: Volunteer, scanner, check-in staff

**Access**:
The list of people who have signed in, and whether each is an Admin, a Helper, or has no access. An Admin grants, changes, or revokes roles on the Access screen. There is no email invite, and the last Admin cannot be demoted or revoked.

**AI assistant**:
An app such as Grok, Claude or ChatGPT that a person connects to Huia through MCP. It acts as that person, limited by their role and the access they granted: **read**, or **read and manage**. Every change it makes is logged against the person, marked with the assistant's name. An Admin can stop all AI assistants with the Organisation's **Allow AI assistants** setting, which also revokes every Connected app.
_Avoid_: Bot, agent, integration

**Connected app**:
A person's grant to an AI assistant, listed on their account page, where they can revoke it. Revoking takes effect on the assistant's next call.
_Avoid_: Token, session, API key

**Branding**:
The Organisation's icon, logo, and accent colour. The icon is the small mark beside the Organisation's name; the logo and accent colour appear on badges and emails. The accent colour also tints the animated cover at the top of the Organisation page, Public pages, and Tickets.
_Avoid_: Theme, brand kit

**Organisation link**:
A link to the Organisation's website or a presence on another platform, identified by its platform and URL. An Organisation can have multiple Organisation links for the same platform.
_Avoid_: Social link, social media link, SNS link

**Policy links**:
Three optional https URLs on the Organisation: event terms, privacy policy, and refund policy. Empty hides that link. Huia does not render the policy body; public pages open the Organisation's own pages in a new tab, and a paid Checkout shows the refund policy beside the price and on Stripe's payment page.

**Time zone**:
The Organisation's IANA time zone. It decides when "today" begins for the public Events list, how scheduled and sent times are shown, and which instant an Event's start and end times name in a calendar file. It does not change Event dates or times: those are the Organisation's local calendar days and wall-clock times.
_Avoid_: Locale, region, timezone

**Phone country**:
The Organisation's country for phone numbers. A phone field starts on it, so a number typed the national way is read in the Organisation's country rather than the visitor's browser locale; the CSV import of Participants starts on it too, and can pick another for one import.
_Avoid_: Dialling code, region, locale

**Organisation page**:
The page at `/` anyone can view without signing in: the Organisation's cover, icon, name, description, organisation links, policy links, and its public Events. It shows no Huia branding and no sign-in link.
_Avoid_: Landing page, storefront, home page

**Public page**:
An Event's page anyone can view without signing in, at `/events/$event`, with its registration or waitlist form and the Organisation links. Every status except Draft is public.
_Avoid_: Listing

**Event feed**:
The Organisation page's upcoming Events as RSS at `/events.rss`, in its footer, and JSON at `/events.json`, typed by `/events.schema.json`. An Event enters RSS once, when it first leaves Draft.
_Avoid_: Subscription, newsletter

### Events and registration

**Event**:
A dated gathering run by the Organisation that people can register for, at `/events/$event`. An Event spans its start through end dates inclusive (a single day when only the start is set); it has no start date until one is set. An Event is all-day unless it has a start time; a timed Event may also have an end time, which can fall on a later end date for an Event that runs past midnight. Slugs are unique across the site.
_Avoid_: Meeting, listing

**Location**:
An optional place for an Event: a name plus the map coordinates to show on its Public page.
_Avoid_: Venue, address

**Draft**:
An Event status. A draft Event is visible only to Admins.
_Avoid_: Unpublished, hidden

**Waitlist**:
An Event status. A waitlist Event has a Public page where people join its Waitlist instead of registering. It can only move to Open.
_Avoid_: Pre-registration, interest list

**Open**:
An Event status. The Event has a Public page and accepts new Registrations. Moving an Event here emails everyone on its Waitlist unless it is Full.
_Avoid_: Accepting registrations, Published, Live, Sales open

**Closed**:
An Event status. The Event keeps its Public page but accepts no new Registrations. It can reopen to Open.
_Avoid_: Ended, archived, unpublished

**Capacity**:
The most Participants an Event will register. Unlimited by default; when limited, registration stops once it is reached. Paid Checkouts in progress hold their spot against it.
_Avoid_: Limit, quota, maximum attendees

**Full**:
An Event with no free places, including Seat holds. Deleting a Registration, releasing a hold, voiding a Ticket before the start, or raising Capacity frees a place.
_Avoid_: Sold out, at capacity, closed

**Waitlist Entry**:
A person's name and email on an Event's Waitlist. People join while the Event has Waitlist status, or while it is Open but Full. An entry is emailed once when the Event is Open and not Full: when it becomes Open, or when a seat frees on a Full Event. Joining again after that email re-queues it for the next freed seat. Emails are unique per Event. A Waitlist Entry is not a Registration.
_Avoid_: Signup, lead, subscriber

**Participant**:
A person registered for an Event, with a name and an email.
_Avoid_: Attendee, registrant, guest

**Registration**:
The record that a Participant signed up for an Event, holding their name, email, and Participant Field answers. An Event either allows one Registration per email or, when its Registration settings allow it, several, such as a parent registering two children under one email. Each Registration has one Ticket and its own confirmation email.
_Avoid_: Signup, booking, order

**Verification code**:
A 6-digit code emailed to the address on a Public page form. A public Registration, Waitlist Entry or Checkout needs a correct one for that email and Event. Single-use; expires after 10 minutes or 5 wrong tries.
_Avoid_: OTP, PIN, magic code

**Allowlist**:
The emails an endpoint the Organisation runs allows into its allowlist-only Events. Huia asks it after a correct Verification code, before a public Registration, Waitlist Entry or Checkout. Admin imports and edits skip it.
_Avoid_: Member list, membership, whitelist

**Participant Field**:
An extra question an Admin adds to an Event's registration form: text, long text, select, or checkbox. An archived field is hidden from new Registrations but keeps its existing answers. Each answer stores the field's label and type as they were at registration.
_Avoid_: Custom field, registration field, form field, question

### Payment

**Ticket price**:
The amount an Event charges per Registration. Zero means the Event is free.
_Avoid_: Fee, cost

**Discount Code**:
A code that reduces an Event's ticket price by a percentage, by a fixed amount, or to free. An Admin can deactivate it, cap how many times it can be used, or restrict it to a validity window.
_Avoid_: Coupon, promo code, voucher

**Checkout**:
A paid Registration, pending, completed, expired, or refunded. Completion creates the Registration or refunds an unfulfillable payment. Free Registrations skip Checkout. Admins see them on Payments.
_Avoid_: Order, cart

**Seat hold**:
A place reserved by a pending Checkout until it completes, expires, or is cancelled.
_Avoid_: Reservation, lock, pending ticket

**Payment dispute**:
A bank challenge to all or part of a payment that suspends its Ticket. Preliminary inquiries and fraud warnings are excluded.

### Attendance

**Ticket**:
Proof of attendance for a registered participant, accessed via a private link at `/t/$token`.
_Avoid_: Pass, Badge

**Suspended Ticket**:
A Ticket blocked from entry that reserves its place. After an organiser win, an Admin can restore or void it.

**Void Ticket**:
A permanently invalid Ticket retaining its Registration and Check-in history. Voiding before the Event starts frees the place without a refund.

**Rolling QR code**:
The QR code on a Ticket. It changes every 30 seconds, so a screenshot stops working.
_Avoid_: Static QR, barcode

**Check-in session**:
One attendance slot on an Event, such as "Session 1", "Day 1", "Morning", or "Evening". Inside Check-in screens, the short label **Session** is used. Every Event starts with one Check-in session; adding more enables multi-session Check-in with one Event-wide active session.
_Avoid_: Slot, sitting, day, wave

**Check-in**:
An Admin or Helper marking a Ticket as attended for a Check-in session, by scanning its Rolling QR code or by hand. A Ticket can record at most one Check-in per Check-in session, and an Admin or Helper can undo a Check-in.
_Avoid_: Scan (the act), redeem, admit

**Door list**:
A printable PDF backup of Participants for use when Huia or the venue network is unavailable. It has checkbox columns for live Check-in sessions and marks invalid Tickets, never digital Check-in state. Only Admins can generate it.
_Avoid_: Check-in list, attendance sheet, printable

### Badges

**Badge**:
A printed name tag for one Participant. Admins can print Badges together on a sheet, and Helpers can reprint a single Badge from Check-in.
_Avoid_: Name tag, lanyard, Ticket

**Badge Template**:
An Event's badge design: sheet layout, badge size, text lines, logos, and accent. Each text line pulls Participant details such as name or email.
_Avoid_: Badge config, layout

**Sponsor**:
A third party whose logo an Admin adds to an Event's badges.
_Avoid_: Partner, supporter

### Communications

**Campaign**:
An email an Admin sends to an Event's Participants, now or at a scheduled time. An Admin can send a scheduled Campaign early. Every Registration gets its own personalised copy, so a parent who registered two children gets one email per child. Campaigns are service messages about an Event the Participant registered for, so there is no unsubscribe; a Draft Event cannot send them. The Waitlist email is separate and goes to Waitlist Entries, not Participants.
_Avoid_: Broadcast, newsletter, mailing list, marketing email

**Suppressed address**:
An address Huia stops emailing after a permanent bounce or spam complaint.
_Avoid_: Blocklist, unsubscribed

**Notification**:
A destination an Admin connects on Settings → Notifications. Each Notification has a channel, its connection details, and the events it reports, such as a registration, check-in, payment, Campaign, or Event change. The message carries only safe facts and never includes an email address, Participant Field answer, or Ticket link.
_Avoid_: Webhook, integration, alert, bot

**Notification channel**:
The service a Notification delivers through. Discord webhooks, Pushover, and email are supported. An email Notification carries one address and starts delivering only after an Admin verifies it with a code sent to that address.

## Relationships

- The **Organisation** has many **Memberships**, many **Events**, and many **Notifications**.
- A **Membership**'s person can have many **Connected apps**, one per **AI assistant**.
- An **Event** has a **Capacity**, and a pending **Checkout** holds a seat against it.
- An **Event** has one or more **Check-in sessions**, with one active at a time.
- An **Event** has many **Participant Fields**, **Discount Codes**, **Checkouts**, **Registrations**, and **Waitlist Entries**, and at most one **Badge Template**.
- A **Registration** belongs to one **Participant** and has one **Ticket**.
- A completed **Checkout** creates one **Registration**.
- A **Ticket** can record one **Check-in** per **Check-in session**.
- A **Check-in** records which **Membership** checked the **Ticket** in.
