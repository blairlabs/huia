# Unified Event Platform

### Why

This project was inspired from my time at a student organisation which hosts Model United Nations (MUN) events. We had to manage payments through manual bank transfer reconciliation, send out Google Forms, manually create badges through Affinity Publisher, use data merge for emails, and it was rough. There were multiple tools, only some people knew how to use them, and these solutions were flaky with multiple sources of truth

### Who

We are building for event organisers. We should focus on those organising events at MUN non-profit organisations such as UN Youth New Zealand first, but eventually we want event organisers from all backgrounds and industries. For example:

- People running tech events
- Startup founders running local meetups
- Students running university club events

We should make it easier for them to manage their events.

### Solution

I’m looking to build a unified event platform.

Here are the features this platform should have:

- **Organisation**

  Users should be able to create and join different organisations (a tenancy), which can have multiple events under them. There should be two roles: `owner` and `member` — where owner simply has more administrative actions and members can carry out all regular tasks except creating events, deleting events, and managing members in that tenant.

- **Events**

  Organisations should own different events. These events store information such as participants, tickets, communications, settings, and more. The event should have a public page, where viewers can see any event information, including the date (start and end days), location, ticket price, and a description/contents of the event.

  The description/contents will be rich text prose. On the admin dashboard we should have a rich text editor, and we render the content on the public page as prose.

  For now, ticket price will be fixed. There will also be discount codes, which event organisers can create, which take off a percentage or fixed amount off the price. We will also support free tickets — if the ticket price ≤ 0, do not require payment.

  Here, there should be actions to sign up to a waitlist, register to the event (acquire ticket), and contact the event organiser.

  For now, the event organiser can be contacted through the email address which is set by the event organiser on that particular event.

- **Waitlist management**

  We should surface a public URL for an event waitlist. Organisers can collect emails through this page, send communications to those on the waitlist, release access in batches, and order the list by priority.

- **Ticketing**

  When acquiring a ticket, participants can be asked for organisation, dietary requirements, emergency contact, accessibility needs, and pronouns. Card payments are handled through Stripe Connect, so each organisation receives funds directly. The platform supports capacity limits, sign-in and attendance recording, refunds, and invoices. Tickets are delivered by email and carry a QR code for scanning at the door. (Apple Wallet / Google Wallet passes are a future feature.)

  Free tickets (price ≤ 0) follow the same flow — QR code and email delivery — but skip Stripe entirely, since there is no payment to process.

  In place of group tickets (a future feature), organisers can bulk-add participants by importing them from a CSV file.

  Beyond the standard fields, each event can define **custom participant fields** — arbitrary metadata attached to participants. For example, MUN events assign each participant a country and a committee. Organisers define these fields per event, set values per participant (manually, via CSV import, or collected at registration), and the values can be surfaced elsewhere, such as on badges.

- **Badges**

  Organisers can generate, customise, and print participant badges, either in batches or one at a time.

  A badge can include:

  - A main logo (the event or organisation logo)
  - The event name
  - Sponsor logos (common for sponsored events)
  - The participant's name
  - Any **custom participant fields** defined for the event — e.g. an MUN attendee's country and committee

  Custom fields (see Ticketing) make the badge layout general: organisers choose which participant fields appear on the badge and where, rather than being limited to a fixed set.

- **Photo gallery**

  A gallery for event photos with full-resolution downloads.

- **Communication**

  Reach participants over email, including automated reminders. Sent through Resend. (SMS, WhatsApp, and RCS are a future feature.)

- **Public schedule**

  A public schedule for the event, with the ability to add sessions to a calendar.

- **Participant information / resources folder**

  A shared space to distribute slides, important documents, and other resources to participants.

- **Audience engagement**

  In-session engagement tools, including live Q&A and response collection.

- **Organiser dashboard & analytics**

  An at-a-glance view per event: tickets sold, revenue, attendance rate, and waitlist size, drawn from the data the platform already holds. This is what makes the platform a single source of truth rather than another disconnected tool.

- **Organisation branding**

  Each organisation can set a logo and accent colour, applied to its public event pages and outgoing emails, so events look official and on-brand.

- **Friendly event URLs**

  Public events are addressed by a human-readable slug (e.g. `org/event-name`) rather than an opaque ID, so links are shareable and memorable.

- **Attendee self-service**

  Participants can view and download their ticket from a link. To cancel or get a refund, they contact the event organiser (self-service cancel/refund is out of scope).

### Future features

These are on the roadmap but out of scope for the initial build:

- **Group tickets** — purchasing and managing tickets in a single group order. For now, organisers use CSV import to bulk-add participants.
- **Consent forms** — versioned consent documents with a signed/agreed record per participant, collected during ticketing.
- **Photo gallery — semantic search & watermarking** — natural-language image search and automatic watermarking, on top of the initial gallery.
- **SMS, WhatsApp & RCS messaging** — additional communication channels beyond email, including automated reminders. Likely via sent.dm.
- **Wallet passes** — Apple Wallet and Google Wallet ticket passes, on top of email + QR delivery.

### Tech stack

- **TanStack Start** — full-stack React framework (routing, SSR, server functions).
- **Convex** — reactive backend, database, and server functions; our primary data layer and real-time sync.
- **WorkOS** (AuthKit) — authentication and organisation/tenant management (see Auth & multi-tenancy below).
- **Stripe Connect** — card payments, routing funds directly to each organisation.
- **Vercel** — hosting and deployment.
- **Tailwind CSS** — styling.
- **shadcn/ui** + **Base UI** — component library and unstyled primitives.
- **cnfast** — drop-in replacement for shadcn's `cn` helper (`import { cn } from "cnfast"`).
- **TanStack Table** — data tables (participant lists, etc.).
- **Embla Carousel** — carousels (e.g. photo gallery).
- **Tiptap** — rich text editor for event descriptions/contents; content rendered as prose on public pages.
- **Fontsource** — self-hosted local fonts.
- **Resend** — transactional email delivery (tickets, invoices, reminders).
- **React Email** (with Tailwind) — authoring email templates as React components.
- **Vercel-style generated avatars** — fallback avatar images generated locally using the technique from `github.com/vercel/avatar` (copied into our codebase, **not** their hosted microservice).
- **Convex file storage** — photo gallery and resource folder uploads.
- **react-pdf** — badge and invoice PDF generation.
- **A QR library** (e.g. `qrcode`) — ticket QR generation and scanning.
- **ics** — calendar invite (.ics) generation for "Add to calendar".
- **Zod** — runtime schema validation (custom fields, CSV import, forms).
- **TanStack Form** — form state and validation, fitting the TanStack ecosystem.
- **t3-env** (framework-agnostic `@t3-oss/env-core`) — typed, validated environment variables, imported from `@/lib/env`.

**Tooling**

- **pnpm** — package manager.
- **oxc** (oxlint + oxfmt) — linting and formatting. oxlint runs the ESLint plugins (Convex dev plugin, eslint-plugin-better-tailwindcss).
- **Fallow** — codebase intelligence: static analysis for unused code and duplication detection.

_No unit or e2e tests for the MVP — Vitest and Playwright are deferred until after the initial build._

_sent.dm (SMS/WhatsApp/RCS) is deferred along with the messaging feature._

### Core priorities

In order: **performance**, **reliability**, **maintainability**.

### MVP slice

The first shippable slice is:

> An organiser can create an organisation, invite collaborators, create and publish a free event, define custom registration fields, collect attendee registrations through a public page, send each attendee a confirmation email with a link to their ticket, and check attendees in from the dashboard on event day by scanning a QR code.

This MVP intentionally focuses on the fundamentals: tenancy, permissions, event publishing, registration, custom participant data, email delivery, ticket self-service, QR-based check-in, the design system, and a schema that can support later payments, badges, schedules, waitlists, and other event operations.

**In scope**

- Organisation creation.
- Member invitations through WorkOS AuthKit basic auth and the WorkOS Invitation API.
- Two roles: `owner` and `member`.
- Event creation, editing, publishing, unpublishing, and deletion.
- Public event page.
- Free registration only; no payment flow.
- Anonymous attendee registration with email address; attendees do not need accounts.
- Multiple registrations with the same email address are allowed, e.g. a parent or teacher registering multiple attendees.
- Custom participant fields per event.
- Confirmation email after registration, containing a link to the attendee's ticket page.
- Attendee self-service ticket page at `/t/:token`, view-only.
- Static QR code on the ticket page for MVP.
- Dashboard check-in flow that scans the QR code and marks the attendee as checked in.
- Organiser-managed registration cancellation/deletion.

**Out of scope for MVP**

- Payments and Stripe Connect.
- Paid tickets, refunds, invoices, discounts, or orders.
- Waitlist.
- Badges.
- CSV import.
- Public schedule.
- Attendee self-service cancellation.
- Capacity limits.
- Rolling QR codes, though the ticket model should leave room for them later.

**Event lifecycle**

- Events can be `draft` or `published` for MVP.
- Publishing/unpublishing only controls visibility: `published` means visible/public, while `draft` means hidden/private.
- A published event can be unpublished back to draft.
- There is no separate published snapshot for MVP. If an event is edited while published, those edits update the live public version immediately.
- Registration can be closed while the public event page remains visible.
- Check-in is not gated by event start date; organisers can check attendees in before the event starts.
- Capacity limits are out of scope. In the future, reaching capacity should close registration.

**Permissions**

- `owner` can invite and manage members.
- `owner` can create and delete events.
- `owner` can publish and unpublish events.
- `owner` can edit events, view registrations, manage registrations, configure custom fields, send event emails, and check attendees in.
- `member` can edit existing draft events.
- `member` cannot invite members.
- `member` cannot create or delete events.
- `member` cannot publish or unpublish events.
- `member` can view registrations and check attendees in.
- Organisations should keep at least one owner during normal role-management flows. If the only owner account is deleted externally, the organisation can become ownerless for now; support can resolve that later.

**Registration, ticketing, and check-in model**

Use `Registration` as the MVP attendee/form-submission concept rather than `Order`. `Order` is deferred until payments, group tickets, receipts, discounts, or line items exist.

- `Registration`
  - Belongs to an event.
  - Stores attendee name, attendee email, registration status, timestamps, and custom field answers.
  - Represents one attendee registration.
  - Does not require attendee account identity.
- `Ticket`
  - Belongs to a registration.
  - Stores the public access token for `/t/:token`.
  - Stores an opaque QR/check-in token or secret.
  - Stores check-in status, checked-in timestamp, and the organiser membership that performed check-in.

Do not enforce unique `(eventId, email)`, because one email address may register multiple attendees.

The public ticket URL should use a random access token, not an internal database ID:

```txt
/t/:token
```

For MVP, the QR code can be static and should resolve server-side through an opaque check-in token. The email should not embed the QR code directly; it should link to the ticket page so rolling QR codes can be added later without changing the email model.

**Custom participant fields**

Organisers can add custom fields after an event is published. Deleting a field archives it rather than destroying existing data.

Supported MVP field types:

- `text`
- `textarea`
- `select`
- `checkbox`

Each field can be required or optional. Required fields apply to future registrations. Do not allow organisers to change a field's type after answers exist.

Recommended Convex-style model:

```txt
ParticipantField
  eventId
  key
  label
  type: text | textarea | select | checkbox
  required
  options
  order
  archivedAt
  createdAt
  updatedAt

Registration
  eventId
  attendeeName
  attendeeEmail
  fieldValues: {
    [fieldId]: {
      labelSnapshot
      typeSnapshot
      value
    }
  }
```

Snapshot field labels and types into registration answers so historical registrations remain intelligible after fields are renamed, reordered, or archived.

**MVP todo list**

- [ ] Bootstrap the app foundation with TanStack Start, Convex, Tailwind, shadcn/ui, Base UI, env validation, linting, formatting, and route conventions.
- [ ] Implement WorkOS AuthKit login/signup/callback.
- [ ] Implement organisation creation and WorkOS-backed member invitations.
- [ ] Mirror WorkOS organisations and memberships into Convex.
- [ ] Implement Convex `memberships` roles and server-side authorisation helpers.
- [ ] Build the org dashboard shell with sidebar navigation, org switcher, and user menu.
- [ ] Implement event CRUD, limited by owner/member permissions.
- [ ] Implement event draft/published state, registration-open state, and owner-only publish/unpublish actions.
- [ ] Build public event pages at `/:org/:event`.
- [ ] Build event settings/editing, including rich text public content.
- [ ] Build custom participant field management with archiving and no type changes after answers exist.
- [ ] Build anonymous public registration for free events.
- [ ] Create registration and ticket records for each submitted registration.
- [ ] Send confirmation email through Resend with a link to `/t/:token`.
- [ ] Build the attendee ticket page with static QR code rendering.
- [ ] Build participant list and participant detail views in the event dashboard.
- [ ] Build organiser-managed registration cancellation/deletion.
- [ ] Build the check-in scanner page and manual fallback lookup.
- [ ] Implement server-side QR/check-in token validation and checked-in state updates.
- [ ] Add basic event analytics for registrations and check-ins.
- [ ] Verify the full MVP path end-to-end: org -> invite -> event -> publish -> register -> email -> ticket -> QR check-in.
- [ ] Create the GitHub repository with the `gh` CLI and push the initial commit.
- [ ] Add a GitHub Actions CI workflow that runs lint and format checks on pushes and pull requests.
- [ ] Create the production Convex deployment and generate a production deploy key (`deployment:deploy`).
- [ ] Set the production Convex deployment's environment variables (WorkOS, Resend, Stripe, and any other backend secrets).
- [ ] Deploy to Vercel: set `CONVEX_DEPLOY_KEY` (Production env only), the build command `pnpm dlx convex deploy --cmd 'pnpm run build'`, and any frontend env vars.

### Dashboard structure

The admin dashboard uses the shadcn **sidebar** in its **inset** variant. The sidebar is the primary navigation and switches between two scopes; tabs are used only for sub-navigation within a section. `<Brand />` (our logo) sits at the top of the sidebar header and a `UserButton` (avatar circle + name) sits in the sidebar footer — both persist across scopes.

**Org scope** (default):

- **Dashboard** — cross-event overview for the organisation
- **Events** — list of events; opening one enters Event scope
- **Members** — owner-only management; members see it read-only
- **Settings** — org name, branding (logo + accent colour), billing

The sidebar header also holds an **org switcher** (switch / create / join organisation).

**Event scope** (after opening an event) — the header shows a back-to-events control and event switcher; the nav swaps to:

- **Overview** — per-event dashboard & analytics (tickets sold, revenue, attendance, waitlist size)
- **Participants** — registrations, custom fields, attendance
- **Tickets** — types, pricing, discount codes, capacity
- **Waitlist**
- **Check-in** — its own item; a focused, phone-friendly QR scanning / sign-in view
- **Communications** — email + automated reminders
- **Badges**
- **Schedule**
- **Resources** — participant docs/slides folder
- **Photos** — gallery
- **Engagement** — live Q&A, responses
- **Settings** — merges the public page (rich-text content, slug, contact email) with operational settings (dates, location, capacity, branding)

**Tabs** handle variations within a section so the sidebar stays flat, e.g.:

- Participants → `All` · `Attendance` · `Imports (CSV)` · `Custom fields`
- Tickets → `Pricing & capacity` · `Discount codes` · `Refunds & invoices`
- Communications → `Compose` · `Automated reminders` · `Sent`
- Settings → `Public page` · `Details` · `Branding` · `Danger zone`

### Auth & multi-tenancy (WorkOS)

Guiding principle: **authentication is global, authorisation is tenant-scoped.**

- **AuthKit** handles login/signup (hosted or embedded). A user identity is global — one account can belong to many organisations.
- **WorkOS Organizations are our tenants.** Each maps 1:1 to an organisation in our app. Organisation membership models who belongs to a tenant; membership status is `pending` (invited) / `active` / `inactive`.
- **Roles:** Convex is the source of truth for the `owner` / `member` role. WorkOS owns identity and membership; the role lives in Convex's `memberships` table and **every authorisation decision is enforced server-side in Convex functions** against that table. This keeps authz in one place, and role changes propagate instantly through Convex's live queries (no token refresh). Client-side guards are convenience only and are always re-checked in the function.
- **Email invitations:** use the WorkOS **Invitation API** to invite people to an organisation by email. If the address has no account yet, they sign up and join the org automatically. Re-check the org's auth policy when an invite is accepted (a tenant may have enabled SSO after the invite was sent).
- **SSO from day one, but not SSO-only:** AuthKit gives us email/password and social login by default; an organisation can additionally configure SSO via AuthKit organisation policies. When a tenant enables SSO, WorkOS disables its other auth methods automatically — we don't build any of this, we just enable it. We are **not** limiting organisations to SSO.
- **Sync to Convex:** WorkOS **webhooks** keep Convex's mirror of organisations and memberships up to date. WorkOS is authoritative for identity/membership; Convex is authoritative for roles and all authorisation, so tenant-scoped queries run against our own data layer rather than round-tripping to WorkOS.

### Routes

**Root**

- `/` — redirects: logged in → dashboard, logged out → `/home`

**Marketing & legal** (public)

- `/home` — landing page
- `/legal/tos` — terms of service
- `/legal/privacy` — privacy policy

**Auth**

- `/login`
- `/signup`
- `/auth/callback` — WorkOS callback

**Public event pages** (addressed by org + event slug)

- `/:org/:event` — public event page (description, dates, location, price)
- `/:org/:event/register` — register / acquire ticket
- `/:org/:event/waitlist` — public waitlist sign-up
- `/:org/:event/schedule` — public schedule

**Attendee self-service**

- `/t/:ticketId` — view / download a ticket (cancel/refund is out of scope; attendees contact the organiser)

**Dashboard — org scope** (authed, under `/dashboard` to avoid colliding with public org slugs)

- `/dashboard` — redirects to the user's current/first org
- `/dashboard/:org` — org dashboard (cross-event overview)
- `/dashboard/:org/events` — events list
- `/dashboard/:org/members` — members
- `/dashboard/:org/settings` — org name, branding, billing

**Dashboard — event scope**

- `/dashboard/:org/events/:event` — event overview & analytics
- `/dashboard/:org/events/:event/participants`
- `/dashboard/:org/events/:event/tickets`
- `/dashboard/:org/events/:event/waitlist`
- `/dashboard/:org/events/:event/check-in`
- `/dashboard/:org/events/:event/communications`
- `/dashboard/:org/events/:event/badges`
- `/dashboard/:org/events/:event/schedule`
- `/dashboard/:org/events/:event/resources`
- `/dashboard/:org/events/:event/photos`
- `/dashboard/:org/events/:event/engagement`
- `/dashboard/:org/events/:event/settings`

Tab sub-views (e.g. Participants → Attendance) are query params or nested segments under each section route, not separate sidebar routes.

**System**

- `*` — 404 not found page

_Slug collisions: public pages live at `/:org/:event` (two segments) while all app routes are single reserved segments (`home`, `legal`, `login`, `signup`, `auth`, `dashboard`, `t`). These words must be reserved and disallowed as org slugs._

### Conventions

- **Imports:** `@/*` maps to `src`, `@/convex/*` maps to Convex. Environment variables are imported from `@/lib/env` (t3-env).
- **shadcn/ui:** initialise with `pnpm dlx shadcn@latest init --preset b43enxPdo --base base --template start` (uses our token preset). Always install components via `pnpm dlx shadcn@latest`, never author them by hand. Use shadcn components wherever possible. shadcn is meant to seed your own component library, so editing generated components is fine — if a generated component fails lints, just fix it. Prefer the `native-select` component over the regular `select`.
- **Button links:** a link that looks like a button must be a semantic `<Link>` styled with `cn(buttonVariants({}))` — never render a link through `<Button>`.
- **Rely on shadcn primitives heavily.** If a shadcn component does the job, use it rather than writing raw Tailwind. Keep the design simple and maintainable.
- **Layout & typography primitives:** build a small set of reusable primitives early — e.g. `<Stack />`, `<Row />`, and text/heading components — so spacing, font sizes, and rhythm stay consistent and systematic across the site instead of being hand-tuned per page.
- **Base UI:** uses render props, not `asChild`.
- **Database schema:** we are not in production. Change the schema freely and reset the dev database when needed — never write migrations or fallbacks. Set things right now rather than carry legacy code or technical debt.
- **Maintainability:** split into reusable components freely. Duplicated logic across files is a code smell — extract it. Change existing code rather than bolting on local workarounds. Don't take shortcuts.
- **Commits:** use [Conventional Commits](https://www.conventionalcommits.org) — a type prefix followed by a short description, e.g. `feat:`, `fix:`, `refactor:`, `chore:`, `style:`, `docs:`, `perf:`, `test:`.

### Deployment & CI

- **Repository:** created with the `gh` CLI. The initial commit follows Conventional Commits.
- **Hosting:** deployed on **Vercel**, with Convex hooked into the Vercel build. See [Convex on Vercel](https://docs.convex.dev/production/hosting/vercel).
- **Convex production deployment:** create a production deployment in the Convex dashboard and generate a **production deploy key** with `deployment:deploy` permissions. Backend secrets (WorkOS, Resend, Stripe, etc.) are configured as environment variables **on the Convex production deployment itself** (via the Convex dashboard / `npx convex env`), not in Vercel — Vercel only needs the deploy key and any frontend-build vars.
- **Vercel build:** set `CONVEX_DEPLOY_KEY` in Vercel (Production environment only) to the Convex production deploy key, and override the build command to:

  ```sh
  pnpm dlx convex deploy --cmd 'pnpm run build'
  ```

  `convex deploy` reads `CONVEX_DEPLOY_KEY`, pushes the Convex functions to production, sets the frontend Convex URL env var for the build, then runs `pnpm run build`. Every push to the default branch redeploys both Convex functions and the frontend.

- **CI:** a **GitHub Actions** workflow runs on every push and pull request. For MVP it installs dependencies with pnpm and runs the lint and format checks (oxlint + oxfmt) — the same checks required before any task is considered complete. Test jobs (Vitest/Playwright) are deferred along with the tests themselves.

### Repo docs

- **README.md:** kept minimal — only the commands to get started and the required environment variables. No overview, structure, or prose.
- **AGENTS.md:** kept very, very minimal. No overview, structure, or prose — just rules, conventions, and our core priorities (performance, reliability, maintainability). It exists to guide agents through those rules, guidelines, and conventions, **not** to provide codebase context — context comes from the codebase itself. Includes task completion requirements — lint and format checks must pass before a task is considered complete.
- **CLAUDE.md:** contains only `@AGENTS.md`.
