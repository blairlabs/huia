import type { Doc, Id, TableNames } from "@/convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import schema from "@/convex/schema";
import type { TestConvex } from "convex-test";
import type { FunctionArgs } from "convex/server";
import { api, internal } from "@/convex/_generated/api";
import { hashVerificationCode, hashVerificationRequest } from "@/convex/lib/verificationCodes";
import { VERIFICATION_CODE_TTL_MS } from "@/shared/verification-code";
import { DEFAULT_TIME_ZONE, todayInTimeZone } from "@/shared/time-zone";
import { FALLBACK_COUNTRY } from "@/shared/phone";
import type { MembershipRole } from "@/shared/permissions";
import { personIndexFields, personSearchText } from "@/convex/lib/tablePages";
import type { RichTextContent } from "@/shared/rich-text";
import { createDefaultCheckInSessions } from "@/shared/check-in-sessions";
import type { CheckInSession } from "@/shared/check-in-sessions";
import { shouldNeverHappen } from "@/shared/defects";
import { readCheckInCounts } from "@/convex/lib/checkInCounts";
import { addRegistrationCounts, withRegistrationCounts } from "@/convex/lib/registrationCounts";
import type { CheckInCounts } from "@/convex/lib/checkInCounts";

/** Build a minimal rich-text document containing a single paragraph with the given text. */
export function richTextDoc(text: string): RichTextContent {
  return {
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  };
}

/** Convex test harness instance typed against the Huia schema. */
export type TestConvexApp = TestConvex<typeof schema>;

let fixtureSequence = 0;

function nextFixtureKey(prefix: string): string {
  fixtureSequence += 1;

  return `${prefix}_${fixtureSequence}`;
}

/** Generate a unique deterministic UUID-shaped submission key for test checkouts and registrations. */
export function nextSubmissionKey(): string {
  fixtureSequence += 1;

  return `00000000-0000-4000-8000-${String(fixtureSequence).padStart(12, "0")}`;
}

function requireInserted<T>(document: T | null, label: string): T {
  if (!document) shouldNeverHappen(`Fixture ${label} was not inserted`);

  return document;
}

const APP_TABLES = Object.keys(schema.tables).filter(
  (table): table is TableNames => table in schema.tables,
);

/**
 * Empties the database, so a property test can run every case in one app.
 *
 * `convexTest` keeps each app it creates in memory until the test ends. This reads pages because
 * `convex-test` also keeps every query that is not paginated.
 */
export async function deleteAllDocuments(ctx: MutationCtx): Promise<void> {
  for (const table of APP_TABLES) {
    const { page, isDone } = await ctx.db.query(table).paginate({ cursor: null, numItems: 500 });

    if (!isDone) shouldNeverHappen(`Table ${table} has more documents than one page`);

    for (const document of page) await ctx.db.delete(table, document._id);
  }
}

/** Insert a default test Organisation document and return the stored record. */
export async function insertOrganization(ctx: MutationCtx): Promise<Doc<"organizations">> {
  const id = await ctx.db.insert("organizations", {
    name: "Test Organisation",
    timeZone: DEFAULT_TIME_ZONE,
    country: FALLBACK_COUNTRY,
    links: [],
    updatedAt: Date.now(),
  });

  return requireInserted(await ctx.db.get("organizations", id), "organization");
}

/** Insert a test Event with sensible defaults (open, free, unlimited Capacity, default Check-in session) and return it. */
export async function insertEvent(
  ctx: MutationCtx,
  args: {
    orgId: Id<"organizations">;
    slug?: string;
    status?: Doc<"events">["status"];
    ticketPriceCents?: number;
    capacity?: number;
    allowMultipleRegistrationsPerEmail?: boolean;
    allowlistOnly?: boolean;
    checkInSessions?: CheckInSession[];
    activeCheckInSessionId?: string;
  },
): Promise<Doc<"events">> {
  const defaultSessions = createDefaultCheckInSessions();
  const checkInSessions = args.checkInSessions ?? defaultSessions.checkInSessions;

  const activeCheckInSessionId =
    args.activeCheckInSessionId ?? checkInSessions[0]?.id ?? defaultSessions.activeCheckInSessionId;

  const id = await ctx.db.insert("events", {
    orgId: args.orgId,
    slug: args.slug ?? nextFixtureKey("event"),
    name: "Test Event",
    status: args.status ?? "open",
    isPublic: (args.status ?? "open") !== "draft",
    ticketPriceCents: args.ticketPriceCents ?? 0,
    capacity: args.capacity ?? 0,
    allowMultipleRegistrationsPerEmail: args.allowMultipleRegistrationsPerEmail ?? true,
    allowlistOnly: args.allowlistOnly ?? false,
    checkInSessions,
    activeCheckInSessionId,
    lastDaySort: 0,
    updatedAt: Date.now(),
  });

  return requireInserted(await ctx.db.get("events", id), "event");
}

/** Read an Event's Check-in counts as the dashboard shows them, failing when the Event is missing. */
export async function eventCheckInCounts(
  ctx: QueryCtx,
  eventId: Id<"events">,
): Promise<CheckInCounts> {
  requireInserted(await ctx.db.get("events", eventId), "event");

  return await readCheckInCounts(ctx, eventId);
}

/** Read an Event with its Check-in and Registration counts filled in from `eventCheckInCounts` and `eventRegistrationCounts`, the shape it had when the counts lived on the Event, or `null` when missing. */
export async function eventWithCounts(ctx: QueryCtx, eventId: Id<"events">) {
  const stored = await ctx.db.get("events", eventId);

  if (!stored) return null;

  const event = await withRegistrationCounts(ctx, stored);
  const counts = await readCheckInCounts(ctx, event._id);

  const checkInSessions = [];

  for (const session of event.checkInSessions) {
    checkInSessions.push({
      ...session,
      checkedInCount: counts.sessionCheckedInCounts[session.id] ?? 0,
    });
  }

  return { ...event, checkedInCount: counts.checkedInCount, checkInSessions };
}

/** Insert a test user and an active Membership with the given role for an Organisation. */
export async function insertMember(
  ctx: MutationCtx,
  organizationId: Id<"organizations">,
  role: MembershipRole,
): Promise<{ user: Doc<"users">; membership: Doc<"memberships"> }> {
  const subject = nextFixtureKey("user");

  const userId = await ctx.db.insert("users", {
    subject,
    email: `${subject}@example.com`,
    nameCustomized: false,
    avatarCustomized: false,
    updatedAt: Date.now(),
  });

  const membershipId = await ctx.db.insert("memberships", {
    orgId: organizationId,
    userId,
    role,
    status: "active",
    updatedAt: Date.now(),
  });

  return {
    user: requireInserted(await ctx.db.get("users", userId), "user"),
    membership: requireInserted(await ctx.db.get("memberships", membershipId), "membership"),
  };
}

/** Insert a test user with an active Admin Membership for an Organisation. */
export async function insertAdmin(
  ctx: MutationCtx,
  organizationId: Id<"organizations">,
): Promise<{ user: Doc<"users">; membership: Doc<"memberships"> }> {
  return await insertMember(ctx, organizationId, "admin");
}

/** Insert a test user with an active Helper Membership for an Organisation. */
export async function insertHelper(
  ctx: MutationCtx,
  organizationId: Id<"organizations">,
): Promise<{ user: Doc<"users">; membership: Doc<"memberships"> }> {
  return await insertMember(ctx, organizationId, "helper");
}

/** Insert a test Registration and its paired Ticket directly, incrementing the Event's registered count. */
export async function insertRegistration(
  ctx: MutationCtx,
  args: {
    event: Doc<"events">;
    name?: string;
    email?: string;
    fieldValues?: Doc<"registrations">["fieldValues"];
  },
): Promise<{ registration: Doc<"registrations">; ticket: Doc<"tickets"> }> {
  const attendeeEmail = args.email ?? `${nextFixtureKey("participant")}@example.com`;
  const now = Date.now();

  const registrationId = await ctx.db.insert("registrations", {
    eventId: args.event._id,
    attendeeName: args.name ?? "Test Participant",
    attendeeEmail,
    ...personIndexFields(args.name ?? "Test Participant", attendeeEmail),
    fieldValues: args.fieldValues ?? {},
    createdDay: todayInTimeZone(DEFAULT_TIME_ZONE, now),
    createdDayShard: 0,
    updatedAt: now,
  });

  const ticketId = await ctx.db.insert("tickets", {
    registrationId,
    eventId: args.event._id,
    accessToken: nextFixtureKey("token"),
    totpSecret: nextFixtureKey("secret"),
    checkIns: {},
    hasCheckIn: false,
    updatedAt: now,
  });

  const event = await ctx.db.get("events", args.event._id);

  if (event) await addRegistrationCounts(ctx, event._id, { registeredCount: 1 });

  return {
    registration: requireInserted(
      await ctx.db.get("registrations", registrationId),
      "registration",
    ),
    ticket: requireInserted(await ctx.db.get("tickets", ticketId), "ticket"),
  };
}

/** Insert an active test Discount Code for an Event (defaults to 50% off) and return it. */
export async function insertDiscountCode(
  ctx: MutationCtx,
  args: {
    event: Doc<"events">;
    code?: string;
    type?: Doc<"discountCodes">["type"];
    value?: number;
    maxUses?: number;
    validFrom?: number;
    validUntil?: number;
    usedCount?: number;
  },
): Promise<Doc<"discountCodes">> {
  const id = await ctx.db.insert("discountCodes", {
    eventId: args.event._id,
    code: args.code ?? nextFixtureKey("CODE"),
    type: args.type ?? "percent",
    value: args.value ?? 50,
    maxUses: args.maxUses,
    validFrom: args.validFrom,
    validUntil: args.validUntil,
    usedCount: args.usedCount ?? 0,
    active: true,
    updatedAt: Date.now(),
  });

  return requireInserted(await ctx.db.get("discountCodes", id), "discount code");
}

/** Insert a test Campaign for an Event with its body (defaults to sending, with no recipients yet) and return the Campaign. */
export async function insertCampaign(
  ctx: MutationCtx,
  args: {
    event: Doc<"events">;
    createdByUserId: Id<"users">;
    subject?: string;
    body?: RichTextContent;
    fields?: Doc<"emailCampaigns">["fields"];
    status?: Doc<"emailCampaigns">["status"];
    recipientCount?: number;
    dispatchedCount?: number;
    batchesStarted?: number;
    scheduledFor?: number;
    sentAt?: number;
  },
): Promise<Doc<"emailCampaigns">> {
  const id = await ctx.db.insert("emailCampaigns", {
    eventId: args.event._id,
    subject: args.subject ?? "Test Campaign",
    fields: args.fields ?? [],
    status: args.status ?? "sending",
    createdByUserId: args.createdByUserId,
    recipientCount: args.recipientCount ?? 0,
    dispatchedCount: args.dispatchedCount ?? 0,
    batchesStarted: args.batchesStarted ?? 0,
    scheduledFor: args.scheduledFor,
    sentAt: args.sentAt,
    updatedAt: Date.now(),
  });

  await ctx.db.insert("emailCampaignBodies", {
    campaignId: id,
    eventId: args.event._id,
    body: args.body ?? richTextDoc("Hello"),
  });

  return requireInserted(await ctx.db.get("emailCampaigns", id), "campaign");
}

/** Insert a pending Checkout whose expiry timestamps are already in the past, optionally holding a seat or discount reservation. */
export async function insertExpiredCheckout(
  ctx: MutationCtx,
  args: {
    event: Doc<"events">;
    discountCodeId?: Id<"discountCodes">;
    amountCents?: number;
    seatHeld?: boolean;
  },
): Promise<Doc<"checkoutSessions">> {
  const now = Date.now();
  const attendeeEmail = `${nextFixtureKey("expired")}@example.com`;

  const id = await ctx.db.insert("checkoutSessions", {
    eventId: args.event._id,
    attendeeName: "Expired Participant",
    attendeeEmail,
    fieldValues: {},
    discount: args.discountCodeId
      ? { codeId: args.discountCodeId, code: "SAVE", amountCents: 0 }
      : undefined,
    amountCents: args.amountCents ?? 500,
    searchText: personSearchText("Expired Participant", attendeeEmail),
    status: "pending",
    detail: {
      kind: "pending",
      seatHeld: args.seatHeld ?? false,
      discountReserved: args.discountCodeId !== undefined,
    },
    submissionKey: nextSubmissionKey(),
    stripeExpiresAt: Math.floor((now - 1_000) / 1_000),
    expiresAt: now - 1_000,
    updatedAt: now - 1_000,
  });

  return requireInserted(await ctx.db.get("checkoutSessions", id), "checkout session");
}

/** Insert a test Payment dispute (defaults to one awaiting a response, with no Checkout) and return it. */
export async function insertPaymentDispute(
  ctx: MutationCtx,
  args: Partial<
    Pick<
      Doc<"paymentDisputes">,
      "stripeDisputeId" | "checkoutId" | "status" | "amountCents" | "updatedAt"
    >
  > = {},
): Promise<Doc<"paymentDisputes">> {
  const id = await ctx.db.insert("paymentDisputes", {
    stripeDisputeId: args.stripeDisputeId ?? nextFixtureKey("dp"),
    checkoutId: args.checkoutId,
    status: args.status ?? "needs_response",
    amountCents: args.amountCents ?? 2_500,
    updatedAt: args.updatedAt ?? Date.now(),
  });

  return requireInserted(await ctx.db.get("paymentDisputes", id), "payment dispute");
}

const TEST_VERIFICATION_CODE = "246810";

/**
 * Seed a Verification code for an Event fixture and return the plaintext code and request token.
 *
 * @throws {Error} If the test has not seeded an Event with the supplied slug.
 */
export async function insertVerificationCode(
  t: TestConvexApp,
  target: { eventSlug: string; email: string },
): Promise<{ verificationCode: string; verificationRequest: string }> {
  const verificationRequest = nextFixtureKey("verification-request");

  await t.run(async (ctx) => {
    const event = await ctx.db
      .query("events")
      .withIndex("by_slug", (q) => q.eq("slug", target.eventSlug))
      .unique();

    if (!event) shouldNeverHappen(`Fixture event ${target.eventSlug} was not found`);

    const email = target.email.trim().toLowerCase();

    await ctx.db.insert("verificationCodes", {
      eventId: event._id,
      email,
      requestHash: await hashVerificationRequest(verificationRequest),
      codeHash: await hashVerificationCode({
        eventId: event._id,
        email,
        code: TEST_VERIFICATION_CODE,
      }),
      failedAttempts: 0,
      expiresAt: Date.now() + VERIFICATION_CODE_TTL_MS,
    });
  });

  return { verificationCode: TEST_VERIFICATION_CODE, verificationRequest };
}

function outcomeError(outcome: { kind: string; message?: string; reason?: string }): Error {
  switch (outcome.kind) {
    case "code-rejected":
    case "discount-code-rejected":
      return new Error(outcome.message);
    case "checkout-refused":
      return new Error(`Checkout refused: ${outcome.reason}`);
    case "already-registered":
      return new Error("This email is already registered for this event");
    case "full":
      return new Error("This event is full");
    default:
      return new Error(`Unexpected outcome ${outcome.kind}`);
  }
}

type RegisterArgs = Omit<
  FunctionArgs<typeof api.registrations.register>,
  "verificationCode" | "verificationRequest"
>;

/** Seed a Verification code and run the public registration action, throwing on any non-registered outcome. */
export async function registerVerified(t: TestConvexApp, args: RegisterArgs) {
  const verification = await insertVerificationCode(t, {
    eventSlug: args.eventSlug,
    email: args.attendeeEmail,
  });

  const outcome = await t.action(api.registrations.register, { ...args, ...verification });

  if (outcome.kind !== "registered") throw outcomeError(outcome);

  return outcome;
}

type JoinArgs = Omit<
  FunctionArgs<typeof api.waitlist.join>,
  "verificationCode" | "verificationRequest"
>;

/** Seed a Verification code and run the public waitlist join action, throwing on any non-joined outcome. */
export async function joinWaitlistVerified(t: TestConvexApp, args: JoinArgs) {
  const verification = await insertVerificationCode(t, {
    eventSlug: args.eventSlug,
    email: args.email,
  });

  const outcome = await t.action(api.waitlist.join, { ...args, ...verification });

  if (outcome.kind !== "joined") throw outcomeError(outcome);

  return outcome;
}

type PrepareArgs = Omit<
  FunctionArgs<typeof internal.checkouts.lifecycle.prepare>,
  "verificationCode" | "verificationRequest" | "allowlistRevision"
>;

/** Seed a Verification code and run the internal Checkout preparation mutation without an Allowlist revision, throwing on rejection. */
export async function prepareVerified(t: TestConvexApp, args: PrepareArgs) {
  const verification = await insertVerificationCode(t, {
    eventSlug: args.eventSlug,
    email: args.attendeeEmail,
  });

  const outcome = await t.mutation(internal.checkouts.lifecycle.prepare, {
    ...args,
    ...verification,
    allowlistRevision: null,
  });

  if (outcome.kind !== "registered" && outcome.kind !== "paid") throw outcomeError(outcome);

  return outcome;
}
