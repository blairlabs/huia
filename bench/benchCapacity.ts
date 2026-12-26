// Scratch benchmark module for a LOCAL backend only. Copied into convex/ of the bench worktree; never committed.
import { v } from "convex/values";
import { internalMutation, internalQuery } from "@/convex/_generated/server";
import type { MutationCtx } from "@/convex/_generated/server";
import { hashVerificationCode, hashVerificationRequest } from "@/convex/lib/verificationCodes";
import { readRegistrationCounts } from "@/convex/lib/registrationCounts";
import { createCheckInSessionId } from "@/shared/check-in-sessions";
import { DEFAULT_TIME_ZONE } from "@/shared/time-zone";
import { FALLBACK_COUNTRY } from "@/shared/phone";

async function orgId(ctx: MutationCtx) {
  const org = await ctx.db.query("organizations").first();
  return (
    org?._id ??
    (await ctx.db.insert("organizations", {
      name: "Bench Org",
      timeZone: DEFAULT_TIME_ZONE,
      country: FALLBACK_COUNTRY,
      links: [],
      updatedAt: Date.now(),
    }))
  );
}

export const setup = internalMutation({
  args: { capacity: v.number(), paid: v.boolean(), n: v.number() },
  handler: async (ctx, { capacity, paid, n }) => {
    const id = createCheckInSessionId();
    const slug = `cap-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const eventId = await ctx.db.insert("events", {
      orgId: await orgId(ctx),
      slug,
      name: "Capacity bench",
      status: "open",
      isPublic: true,
      ticketPriceCents: paid ? 2500 : 0,
      capacity,
      allowMultipleRegistrationsPerEmail: false,
      allowlistOnly: false,
      checkInSessions: [{ id, name: "Session 1" }],
      activeCheckInSessionId: id,
      lastDaySort: 0,
      waitlistCount: 0,
      updatedAt: Date.now(),
    } as any);
    const people = [];
    for (let i = 0; i < n; i += 1) {
      const email = `cap${i}-${slug}@example.com`;
      const request = `req-${i}-${Math.random()}`;
      await ctx.db.insert("verificationCodes", {
        eventId,
        email,
        requestHash: await hashVerificationRequest(request),
        codeHash: await hashVerificationCode({ eventId, email, code: "246810" }),
        failedAttempts: 0,
        expiresAt: Date.now() + 60 * 60_000,
      });
      people.push({ email, request });
    }
    return { eventId, slug, people };
  },
});

export const shortenHolds = internalMutation({
  args: { eventId: v.id("events"), ms: v.number(), fraction: v.number() },
  handler: async (ctx, { eventId, ms, fraction }) => {
    const pending = await ctx.db
      .query("checkoutSessions")
      .withIndex("by_event_and_status", (q) => q.eq("eventId", eventId).eq("status", "pending"))
      .take(1000);
    let shortened = 0;
    for (const checkout of pending) {
      if (Math.random() >= fraction) continue;
      const expiresAt = Math.min(checkout.expiresAt, Date.now() + Math.random() * ms);
      await ctx.db.patch("checkoutSessions", checkout._id, { expiresAt });
      shortened += 1;
    }
    return shortened;
  },
});

export const pendingIds = internalQuery({
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) =>
    (
      await ctx.db
        .query("checkoutSessions")
        .withIndex("by_event_and_status", (q) => q.eq("eventId", eventId).eq("status", "pending"))
        .take(1000)
    ).map((c) => c._id),
});

export const verify = internalQuery({
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await ctx.db.get("events", eventId);
    const regs = await ctx.db
      .query("registrations")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .take(10000);
    const pending = await ctx.db
      .query("checkoutSessions")
      .withIndex("by_event_and_status", (q) => q.eq("eventId", eventId).eq("status", "pending"))
      .take(10000);
    const counted = await readRegistrationCounts(ctx, eventId);
    const truth = {
      registeredCount: regs.filter((r) => r.capacityReleasedAt === undefined).length,
      heldCount: pending.filter((c) => c.detail.kind === "pending" && c.detail.seatHeld).length,
      releasedRegistrationCount: regs.filter((r) => r.capacityReleasedAt !== undefined).length,
    };
    return { capacity: event?.capacity ?? 0, counted, truth };
  },
});

export const seedEvents = internalMutation({
  args: { n: v.number(), unlimitedEvery: v.number() },
  handler: async (ctx, { n, unlimitedEvery }) => {
    const org = await orgId(ctx);
    for (let i = 0; i < n; i += 1) {
      const id = createCheckInSessionId();
      const unlimited = unlimitedEvery > 0 && i % unlimitedEvery === 0;
      const eventId = await ctx.db.insert("events", {
        orgId: org,
        slug: `list-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
        name: `List bench ${i}`,
        status: "open",
        isPublic: true,
        ticketPriceCents: 0,
        capacity: unlimited ? 0 : 100,
        allowMultipleRegistrationsPerEmail: true,
        allowlistOnly: false,
        checkInSessions: [{ id, name: "Session 1" }],
        activeCheckInSessionId: id,
        lastDaySort: 0,
        waitlistCount: 0,
        registeredCount: i % 7,
        updatedAt: Date.now(),
      } as any);
      const shards = unlimited ? 8 : 1;
      for (let shard = 0; shard < shards; shard += 1) {
        await ctx.db.insert("eventRegistrationCounts", {
          eventId,
          ...(SHARDED ? { shard } : {}),
          registeredCount: i % 5,
          heldCount: 0,
          releasedRegistrationCount: 0,
        } as any);
        if (!SHARDED) break;
      }
    }
  },
});

/** The admin-free body of `events/queries:listForOrg`, minus permission checks. */
export const listForOrgBody = internalQuery({
  args: { r: v.optional(v.number()) },
  handler: async (ctx) => {
    const events = await ctx.db.query("events").order("desc").take(501);
    const counted = await LIST_COUNTS(ctx, events);
    return counted.length;
  },
});

export const listPlain = internalQuery({
  args: { r: v.optional(v.number()) },
  handler: async (ctx) => (await ctx.db.query("events").order("desc").take(501)).length,
});

export const clearCounts = internalMutation({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("eventRegistrationCounts").take(4000);
    for (const row of rows) await ctx.db.delete("eventRegistrationCounts", row._id);
    return rows.length;
  },
});
