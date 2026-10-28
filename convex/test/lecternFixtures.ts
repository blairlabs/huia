import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { DEFAULT_TIME_ZONE } from "../lib/timeZone";

let fixtureSequence = 0;

function nextFixtureKey(prefix: string): string {
  fixtureSequence += 1;

  return `${prefix}_${fixtureSequence}`;
}

/** A fresh UUID for a checkout submission attempt. */
export function nextSubmissionKey(): string {
  fixtureSequence += 1;

  return `00000000-0000-4000-8000-${String(fixtureSequence).padStart(12, "0")}`;
}

function requireInserted<T>(document: T | null, label: string): T {
  if (!document) throw new Error(`Fixture ${label} was not inserted`);

  return document;
}

/** Inserts the deployment's organisation. */
export async function insertOrganization(ctx: MutationCtx): Promise<Doc<"organizations">> {
  const id = await ctx.db.insert("organizations", {
    name: "Test Organisation",
    timeZone: DEFAULT_TIME_ZONE,
    updatedAt: Date.now(),
  });

  return requireInserted(await ctx.db.get("organizations", id), "organization");
}

/** Inserts an event owned by `orgId`, accepting registrations by default. */
export async function insertEvent(
  ctx: MutationCtx,
  args: {
    orgId: Id<"organizations">;
    slug?: string;
    status?: Doc<"events">["status"];
    ticketPriceCents?: number;
    capacity?: number;
    allowMultipleRegistrationsPerEmail?: boolean;
  },
): Promise<Doc<"events">> {
  const id = await ctx.db.insert("events", {
    orgId: args.orgId,
    slug: args.slug ?? nextFixtureKey("event"),
    name: "Test Event",
    status: args.status ?? "accepting",
    isPublic: (args.status ?? "accepting") !== "draft",
    ticketPriceCents: args.ticketPriceCents ?? 0,
    capacity: args.capacity ?? 0,
    allowMultipleRegistrationsPerEmail: args.allowMultipleRegistrationsPerEmail ?? true,
    lastDaySort: 0,
    registeredCount: 0,
    checkedInCount: 0,
    waitlistCount: 0,
    heldCount: 0,
    updatedAt: Date.now(),
  });

  return requireInserted(await ctx.db.get("events", id), "event");
}

/** Inserts an active admin of `organizationId` with a matching user row. */
export async function insertAdmin(
  ctx: MutationCtx,
  organizationId: Id<"organizations">,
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
    role: "admin",
    status: "active",
    updatedAt: Date.now(),
  });

  return {
    user: requireInserted(await ctx.db.get("users", userId), "user"),
    membership: requireInserted(await ctx.db.get("memberships", membershipId), "membership"),
  };
}

/** Inserts a registration and its ticket, keeping the event count in step. */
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
    fieldValues: args.fieldValues ?? {},
    updatedAt: now,
  });

  const ticketId = await ctx.db.insert("tickets", {
    registrationId,
    eventId: args.event._id,
    accessToken: nextFixtureKey("token"),
    totpSecret: nextFixtureKey("secret"),
    updatedAt: now,
  });

  const event = await ctx.db.get("events", args.event._id);

  if (event) {
    await ctx.db.patch("events", event._id, {
      registeredCount: event.registeredCount + 1,
      updatedAt: now,
    });
  }

  return {
    registration: requireInserted(
      await ctx.db.get("registrations", registrationId),
      "registration",
    ),
    ticket: requireInserted(await ctx.db.get("tickets", ticketId), "ticket"),
  };
}

/** Inserts an active discount code with a half-price default. */
export async function insertDiscountCode(
  ctx: MutationCtx,
  args: {
    event: Doc<"events">;
    code?: string;
    type?: Doc<"discountCodes">["type"];
    value?: number;
    maxUses?: number;
    usedCount?: number;
  },
): Promise<Doc<"discountCodes">> {
  const id = await ctx.db.insert("discountCodes", {
    eventId: args.event._id,
    code: args.code ?? nextFixtureKey("CODE"),
    type: args.type ?? "percent",
    value: args.value ?? 50,
    maxUses: args.maxUses,
    usedCount: args.usedCount ?? 0,
    active: true,
    updatedAt: Date.now(),
  });

  return requireInserted(await ctx.db.get("discountCodes", id), "discount code");
}

/** Inserts a pending checkout that is already past its expiry. */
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

  const id = await ctx.db.insert("checkoutSessions", {
    eventId: args.event._id,
    attendeeName: "Expired Participant",
    attendeeEmail: `${nextFixtureKey("expired")}@example.com`,
    fieldValues: {},
    discountCodeId: args.discountCodeId,
    discountUseReserved: args.discountCodeId !== undefined,
    amountCents: args.amountCents ?? 500,
    status: "pending",
    seatHeld: args.seatHeld ?? false,
    submissionKey: nextSubmissionKey(),
    stripeExpiresAt: Math.floor((now - 1_000) / 1_000),
    expiresAt: now - 1_000,
    updatedAt: now - 1_000,
  });

  return requireInserted(await ctx.db.get("checkoutSessions", id), "checkout session");
}
