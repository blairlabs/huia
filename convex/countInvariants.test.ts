/// <reference types="vite/client" />
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { api, internal } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import schema from "@/convex/schema";
import { readCheckInCounts } from "@/convex/lib/checkInCounts";
import { readRegistrationCounts } from "@/convex/lib/registrationCounts";
import { personIndexFields, personSearchText } from "@/convex/lib/tablePages";
import {
  insertAdmin,
  insertEvent,
  insertOrganization,
  insertVerificationCode,
  nextSubmissionKey,
} from "@/convex/test/huiaFixtures.testHelper";
import type { TestConvexApp } from "@/convex/test/huiaFixtures.testHelper";
import { hasAnyTicketCheckIn } from "@/shared/check-in-sessions";
import { DEFAULT_TIME_ZONE, todayInTimeZone } from "@/shared/time-zone";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];

const STEPS = 120;

/** Every Event in a run stays far below this, so one `take` reads all of an Event's rows. */
const ROW_BOUND = 500;

beforeEach(() => {
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_fixture");
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-28T09:00:00.000Z"));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

/** Every count the app keeps for an Event. */
type Counts = {
  registeredCount: number;
  heldCount: number;
  releasedRegistrationCount: number;
  waitlistCount: number;
  checkedInCount: number;
  sessionCheckedInCounts: Record<string, number>;
};

/** Read an Event's counts the way the app reads them. */
async function countsAsRead(ctx: QueryCtx, event: Doc<"events">): Promise<Counts> {
  const [registrations, checkIns] = await Promise.all([
    readRegistrationCounts(ctx, event._id),
    readCheckInCounts(ctx, event._id),
  ]);

  return { ...registrations, waitlistCount: event.waitlistCount, ...checkIns };
}

/** Recount an Event's counts from the source documents: Registrations, Checkouts, Waitlist Entries and Tickets. */
async function countsFromSource(ctx: QueryCtx, event: Doc<"events">): Promise<Counts> {
  const [registrations, pending, waitlist, tickets] = await Promise.all([
    ctx.db
      .query("registrations")
      .withIndex("by_event", (q) => q.eq("eventId", event._id))
      .take(ROW_BOUND),
    ctx.db
      .query("checkoutSessions")
      .withIndex("by_event_and_status", (q) => q.eq("eventId", event._id).eq("status", "pending"))
      .take(ROW_BOUND),
    ctx.db
      .query("waitlistEntries")
      .withIndex("by_event", (q) => q.eq("eventId", event._id))
      .take(ROW_BOUND),
    ctx.db
      .query("tickets")
      .withIndex("by_event", (q) => q.eq("eventId", event._id))
      .take(ROW_BOUND),
  ]);

  const sessionCheckedInCounts: Record<string, number> = {};

  for (const session of event.checkInSessions) {
    sessionCheckedInCounts[session.id] = tickets.filter((ticket) =>
      Object.hasOwn(ticket.checkIns, session.id),
    ).length;
  }

  return {
    registeredCount: registrations.filter((reg) => reg.capacityReleasedAt === undefined).length,
    heldCount: pending.filter(
      (checkout) => checkout.detail.kind === "pending" && checkout.detail.seatHeld,
    ).length,
    releasedRegistrationCount: registrations.filter((reg) => reg.capacityReleasedAt !== undefined)
      .length,
    waitlistCount: waitlist.length,
    checkedInCount: tickets.filter((ticket) => hasAnyTicketCheckIn(ticket.checkIns)).length,
    sessionCheckedInCounts,
  };
}

/** Rows that must go when their Event does. */
async function leftoverCountRows(ctx: QueryCtx, eventId: Id<"events">): Promise<number> {
  const [checkIns, registrations] = await Promise.all([
    ctx.db
      .query("eventCheckInCounts")
      .withIndex("by_event_and_shard", (q) => q.eq("eventId", eventId))
      .take(ROW_BOUND),
    ctx.db
      .query("eventRegistrationCounts")
      .withIndex("by_event_and_shard", (q) => q.eq("eventId", eventId))
      .take(ROW_BOUND),
  ]);

  return checkIns.length + registrations.length;
}

/** A small deterministic PRNG (mulberry32), so a failing seed replays exactly. */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;

  return () => {
    state = (state + 0x6d_2b_79_f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed);

    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

type TrackedEvent = { id: Id<"events">; slug: string; paid: boolean; label: string };

type Run = {
  t: TestConvexApp;
  asAdmin: ReturnType<TestConvexApp["withIdentity"]>;
  events: TrackedEvent[];
  deleted: Array<Id<"events">>;
  random: () => number;
  emails: number;
  succeeded: Map<string, number>;
};

function pick<T>(run: Run, items: readonly T[]): T | undefined {
  return items[Math.floor(run.random() * items.length)];
}

function nextEmail(run: Run): string {
  run.emails += 1;

  return `p${run.emails}@example.com`;
}

function succeeded(run: Run, op: string): void {
  run.succeeded.set(op, (run.succeeded.get(op) ?? 0) + 1);
}

/** Insert a Registration and its Ticket without touching any count, as a document written before counts moved off the Event. */
async function insertUncountedRegistration(
  ctx: MutationCtx,
  eventId: Id<"events">,
  email: string,
  extra: { capacityReleasedAt?: number; checkIns?: Doc<"tickets">["checkIns"] } = {},
) {
  const now = Date.now();

  const registrationId = await ctx.db.insert("registrations", {
    eventId,
    attendeeName: "Legacy Participant",
    attendeeEmail: email,
    ...personIndexFields("Legacy Participant", email),
    fieldValues: {},
    createdDay: todayInTimeZone(DEFAULT_TIME_ZONE, now),
    capacityReleasedAt: extra.capacityReleasedAt,
    updatedAt: now,
  });

  const checkIns = extra.checkIns ?? {};

  await ctx.db.insert("tickets", {
    registrationId,
    eventId,
    accessToken: `legacy-token-${email}`,
    totpSecret: `legacy-secret-${email}`,
    checkIns,
    hasCheckIn: hasAnyTicketCheckIn(checkIns),
    updatedAt: now,
  });
}

/**
 * An Event that existed before counts moved off it: its documents carry every count, and no count rows exist.
 * Seats: 3 registered (2 checked in), 1 released and 1 held.
 */
async function insertPreExistingEvent(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  args: { paid: boolean; capacity: number; adminMembershipId: Id<"memberships"> },
): Promise<Doc<"events">> {
  const event = await insertEvent(ctx, {
    orgId,
    capacity: args.capacity,
    ticketPriceCents: args.paid ? 2_500 : 0,
    allowMultipleRegistrationsPerEmail: false,
  });

  const sessionId = event.activeCheckInSessionId;
  const checkedIn = { [sessionId]: { at: 1_000, by: args.adminMembershipId } };
  const prefix = args.paid ? "legacy-paid" : "legacy-free";

  await insertUncountedRegistration(ctx, event._id, `${prefix}-1@example.com`, {
    checkIns: checkedIn,
  });
  await insertUncountedRegistration(ctx, event._id, `${prefix}-2@example.com`, {
    checkIns: checkedIn,
  });
  await insertUncountedRegistration(ctx, event._id, `${prefix}-3@example.com`);
  await insertUncountedRegistration(ctx, event._id, `${prefix}-4@example.com`, {
    capacityReleasedAt: 1_000,
  });

  const now = Date.now();
  const heldEmail = `${prefix}-held@example.com`;

  await ctx.db.insert("checkoutSessions", {
    eventId: event._id,
    attendeeName: "Held Participant",
    attendeeEmail: heldEmail,
    fieldValues: {},
    amountCents: 2_500,
    searchText: personSearchText("Held Participant", heldEmail),
    status: "pending",
    detail: { kind: "pending", seatHeld: true, discountReserved: false },
    submissionKey: nextSubmissionKey(),
    stripeExpiresAt: Math.floor((now + 30 * 60_000) / 1_000),
    expiresAt: now + 30 * 60_000,
    updatedAt: now,
  });

  const waitlistEmail = `${prefix}-waiting@example.com`;

  await ctx.db.insert("waitlistEntries", {
    eventId: event._id,
    name: "Waiting Participant",
    email: waitlistEmail,
    ...personIndexFields("Waiting Participant", waitlistEmail),
    updatedAt: now,
  });

  await ctx.db.patch("events", event._id, {
    registeredCount: 3,
    releasedRegistrationCount: 1,
    heldCount: 1,
    waitlistCount: 1,
    checkedInCount: 2,
    checkInSessions: [{ id: sessionId, name: "Session 1", checkedInCount: 2 }],
  });

  const stored = await ctx.db.get("events", event._id);

  if (!stored) throw new Error("Event missing");

  return stored;
}

async function setUp(seed: number): Promise<Run> {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);

  const fixture = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const admin = await insertAdmin(ctx, org._id);

    const membershipId = admin.membership._id;

    const events = [
      await insertPreExistingEvent(ctx, org._id, {
        paid: false,
        capacity: 6,
        adminMembershipId: membershipId,
      }),
      await insertPreExistingEvent(ctx, org._id, {
        paid: true,
        capacity: 6,
        adminMembershipId: membershipId,
      }),
      await insertPreExistingEvent(ctx, org._id, {
        paid: false,
        capacity: 0,
        adminMembershipId: membershipId,
      }),
      await insertEvent(ctx, {
        orgId: org._id,
        capacity: 0,
        allowMultipleRegistrationsPerEmail: false,
      }),
      await insertEvent(ctx, {
        orgId: org._id,
        capacity: 4,
        allowMultipleRegistrationsPerEmail: false,
      }),
      await insertEvent(ctx, {
        orgId: org._id,
        capacity: 3,
        ticketPriceCents: 2_500,
        allowMultipleRegistrationsPerEmail: false,
      }),
    ];

    return { admin, events };
  });

  const labels = [
    "pre-existing free",
    "pre-existing paid",
    "pre-existing unlimited",
    "new unlimited",
    "new free",
    "new paid",
  ];

  return {
    t,
    asAdmin: t.withIdentity({ subject: fixture.admin.user.subject }),
    events: fixture.events.map((event, index) => ({
      id: event._id,
      slug: event.slug,
      paid: event.ticketPriceCents > 0,
      label: labels[index] ?? "event",
    })),
    deleted: [],
    random: seededRandom(seed),
    emails: 0,
    succeeded: new Map(),
  };
}

async function eventDoc(run: Run, eventId: Id<"events">) {
  return await run.t.run(async (ctx) => await ctx.db.get("events", eventId));
}

/** Read an Event's source documents, for an operation to pick one to act on. */
async function eventRows(run: Run, eventId: Id<"events">) {
  return await run.t.run(async (ctx) => {
    const [registrations, checkouts, tickets, waitlistEntries] = await Promise.all([
      ctx.db
        .query("registrations")
        .withIndex("by_event", (q) => q.eq("eventId", eventId))
        .take(ROW_BOUND),
      ctx.db
        .query("checkoutSessions")
        .withIndex("by_event", (q) => q.eq("eventId", eventId))
        .take(ROW_BOUND),
      ctx.db
        .query("tickets")
        .withIndex("by_event", (q) => q.eq("eventId", eventId))
        .take(ROW_BOUND),
      ctx.db
        .query("waitlistEntries")
        .withIndex("by_event", (q) => q.eq("eventId", eventId))
        .take(ROW_BOUND),
    ]);

    return { registrations, checkouts, tickets, waitlistEntries };
  });
}

async function register(run: Run, event: TrackedEvent, email = nextEmail(run)) {
  if (event.paid) {
    const verification = await insertVerificationCode(run.t, { eventSlug: event.slug, email });

    const outcome = await run.t.mutation(internal.checkouts.lifecycle.prepare, {
      eventSlug: event.slug,
      attendeeName: "Random Participant",
      attendeeEmail: email,
      answers: {},
      submissionKey: nextSubmissionKey(),
      allowlistRevision: null,
      ...verification,
    });

    if (outcome.kind === "paid") succeeded(run, "hold");

    return;
  }

  const verification = await insertVerificationCode(run.t, { eventSlug: event.slug, email });

  const outcome = await run.t.action(api.registrations.register, {
    eventSlug: event.slug,
    attendeeName: "Random Participant",
    attendeeEmail: email,
    answers: {},
    ...verification,
  });

  if (outcome.kind === "registered") succeeded(run, "register");
}

async function pendingHold(run: Run, event: TrackedEvent) {
  const pending = (await eventRows(run, event.id)).checkouts.filter(
    (checkout) => checkout.status === "pending",
  );

  return pick(run, pending);
}

type Operation = (run: Run, event: TrackedEvent) => Promise<void>;

const OPERATIONS = {
  register: async (run, event) => await register(run, event),
  expireHold: async (run, event) => {
    const checkout = await pendingHold(run, event);

    if (!checkout) return;

    await run.t.run(async (ctx) => {
      await ctx.db.patch("checkoutSessions", checkout._id, { expiresAt: Date.now() - 1 });
    });
    await run.t.mutation(internal.checkouts.lifecycle.sweepExpired, {});
    succeeded(run, "expireHold");
  },
  cancelHold: async (run, event) => {
    const checkout = await pendingHold(run, event);

    if (!checkout) return;

    await run.t.mutation(internal.checkouts.lifecycle.release, {
      checkoutId: checkout._id,
      reason: "cancelled",
    });
    succeeded(run, "cancelHold");
  },
  payHold: async (run, event) => {
    const checkout = await pendingHold(run, event);

    if (!checkout) return;

    const stripeSessionId = `cs_${checkout._id}`;

    await run.t.mutation(internal.checkouts.lifecycle.attachSession, {
      checkoutId: checkout._id,
      stripeSessionId,
    });

    const outcome = await run.t.mutation(internal.checkouts.lifecycle.complete, {
      stripeSessionId,
    });

    succeeded(run, `payHold:${outcome.kind}`);
  },
  refund: async (run, event) => {
    const completed = (await eventRows(run, event.id)).checkouts.filter(
      (checkout) => checkout.detail.kind === "completed",
    );

    const checkout = pick(run, completed);

    if (!checkout) return;

    await run.t.mutation(internal.checkouts.disputes.recordDispute, {
      stripeDisputeId: `dp_${checkout._id}`,
      checkoutId: checkout._id,
      status: "lost",
      amountCents: checkout.amountCents,
    });
    succeeded(run, "refund");
  },
  joinWaitlist: async (run, event) => {
    const email = nextEmail(run);
    const verification = await insertVerificationCode(run.t, { eventSlug: event.slug, email });

    try {
      await run.t.action(api.waitlist.join, {
        eventSlug: event.slug,
        name: "Waiting Participant",
        email,
        ...verification,
      });
      succeeded(run, "joinWaitlist");
    } catch (cause) {
      if (!(cause instanceof ConvexError)) throw cause;

      succeeded(run, "refused:joinWaitlist");
    }
  },
  promoteFromWaitlist: async (run, event) => {
    const entry = pick(run, (await eventRows(run, event.id)).waitlistEntries);

    if (!entry) return;

    await register(run, event, entry.email);
    succeeded(run, "promoteFromWaitlist");
  },
  checkIn: async (run, event) => {
    const ticket = pick(run, (await eventRows(run, event.id)).tickets);

    if (!ticket) return;

    await run.asAdmin.mutation(api.tickets.checkInByTicketId, {
      eventId: event.id,
      ticketId: ticket._id,
    });
    succeeded(run, "checkIn");
  },
  undoCheckIn: async (run, event) => {
    const ticket = pick(
      run,
      (await eventRows(run, event.id)).tickets.filter((row) => row.hasCheckIn),
    );

    if (!ticket) return;

    await run.asAdmin.mutation(api.tickets.undoCheckIn, { ticketId: ticket._id });
    succeeded(run, "undoCheckIn");
  },
  addSession: async (run, event) => {
    const sessionId = await run.asAdmin.mutation(api.events.checkInSessions.create, {
      eventId: event.id,
      name: `Session ${nextEmail(run)}`,
    });

    await run.asAdmin.mutation(api.events.checkInSessions.setActive, {
      eventId: event.id,
      sessionId,
    });
    succeeded(run, "addSession");
  },
  switchSession: async (run, event) => {
    const doc = await eventDoc(run, event.id);
    const session = pick(run, doc?.checkInSessions.filter((live) => !live.deletingAt) ?? []);

    if (!session) return;

    await run.asAdmin.mutation(api.events.checkInSessions.setActive, {
      eventId: event.id,
      sessionId: session.id,
    });
    succeeded(run, "switchSession");
  },
  removeSession: async (run, event) => {
    const doc = await eventDoc(run, event.id);
    const live = doc?.checkInSessions.filter((session) => !session.deletingAt) ?? [];
    const session = pick(run, live);

    if (!session || live.length < 2) return;

    const counts = await run.asAdmin.query(api.events.queries.checkInCounts, { eventId: event.id });

    await run.asAdmin.mutation(api.events.checkInSessions.remove, {
      eventId: event.id,
      sessionId: session.id,
      expectedCheckedInCount: counts?.sessionCheckedInCounts[session.id] ?? 0,
    });
    succeeded(run, "removeSession");
  },
  removeRegistration: async (run, event) => {
    const registration = pick(run, (await eventRows(run, event.id)).registrations);

    if (!registration) return;

    await run.asAdmin.mutation(api.registrations.remove, { registrationId: registration._id });
    succeeded(run, "removeRegistration");
  },
  bulkRemove: async (run, event) => {
    const registrations = (await eventRows(run, event.id)).registrations.filter(
      () => run.random() < 0.5,
    );

    if (registrations.length === 0) return;

    await run.asAdmin.mutation(api.registrations.removeMany, {
      registrationIds: registrations.map((registration) => registration._id),
    });
    succeeded(run, "bulkRemove");
  },
  changeCapacity: async (run, event) => {
    const counts = await run.t.run(async (ctx) => await readRegistrationCounts(ctx, event.id));

    const capacity =
      run.random() < 0.3
        ? 0
        : counts.registeredCount + counts.heldCount + Math.floor(run.random() * 3);

    await run.asAdmin.mutation(api.events.edit.update, { eventId: event.id, capacity });
    succeeded(run, "changeCapacity");
  },
  duplicateEvent: async (run, event) => {
    const duplicatedId = await run.asAdmin.mutation(api.events.edit.duplicate, {
      eventId: event.id,
      name: `Copy ${run.emails}`,
    });

    await run.asAdmin.mutation(api.events.lifecycle.setStatus, {
      eventId: duplicatedId,
      from: "draft",
      status: "open",
    });

    const doc = await eventDoc(run, duplicatedId);

    if (!doc) throw new Error("Duplicated Event missing");

    run.events.push({
      id: doc._id,
      slug: doc.slug,
      paid: event.paid,
      label: `copy of ${event.label}`,
    });
    succeeded(run, "duplicateEvent");
  },
  deleteEvent: async (run, event) => {
    if (run.events.length <= 3) return;

    await run.asAdmin.mutation(api.events.lifecycle.remove, { eventId: event.id });

    for (let batch = 0; batch < 20 && (await eventDoc(run, event.id)); batch += 1) {
      await run.t.mutation(internal.events.lifecycle.cascadeDelete, { eventId: event.id });
    }

    run.events = run.events.filter((tracked) => tracked.id !== event.id);
    run.deleted.push(event.id);
    succeeded(run, "deleteEvent");
  },
} satisfies Record<string, Operation>;

type OperationName = keyof typeof OPERATIONS;

/** How often each operation is drawn, relative to the others. */
const OPERATION_WEIGHTS: ReadonlyArray<readonly [OperationName, number]> = [
  ["register", 5],
  ["expireHold", 2],
  ["cancelHold", 1],
  ["payHold", 2],
  ["refund", 2],
  ["joinWaitlist", 2],
  ["promoteFromWaitlist", 1],
  ["checkIn", 4],
  ["undoCheckIn", 2],
  ["addSession", 2],
  ["switchSession", 1],
  ["removeSession", 3],
  ["removeRegistration", 1],
  ["bulkRemove", 1],
  ["changeCapacity", 2],
  ["duplicateEvent", 1],
  ["deleteEvent", 1],
];

const WEIGHTED_OPERATIONS: OperationName[] = [];

for (const [name, weight] of OPERATION_WEIGHTS) {
  for (let copy = 0; copy < weight; copy += 1) WEIGHTED_OPERATIONS.push(name);
}

async function assertCountsMatchSource(run: Run, step: string): Promise<void> {
  const mismatches = await run.t.run(async (ctx) => {
    const found = [];

    for (const tracked of run.events) {
      const event = await ctx.db.get("events", tracked.id);

      if (!event) {
        found.push({ event: tracked.label, missing: true });
        continue;
      }

      const [read, source] = await Promise.all([
        countsAsRead(ctx, event),
        countsFromSource(ctx, event),
      ]);

      const overCapacity =
        event.capacity > 0 && read.registeredCount + read.heldCount > event.capacity;

      if (JSON.stringify(read) !== JSON.stringify(source) || overCapacity) {
        found.push({ event: tracked.label, read, source, capacity: event.capacity });
      }
    }

    for (const eventId of run.deleted) {
      const leftover = await leftoverCountRows(ctx, eventId);

      if (leftover > 0) found.push({ deletedEvent: eventId, leftover });
    }

    return found;
  });

  expect(mismatches, `after ${step}`).toEqual([]);
}

async function runSeed(seed: number): Promise<Map<string, number>> {
  const run = await setUp(seed);

  await assertCountsMatchSource(run, `seed ${seed} setup`);

  for (let step = 0; step < STEPS; step += 1) {
    const name = pick(run, WEIGHTED_OPERATIONS) ?? "register";
    const event = pick(run, run.events);
    const operation: Operation = OPERATIONS[name];

    if (!event) continue;

    try {
      await operation(run, event);
    } catch (cause) {
      if (!(cause instanceof ConvexError)) throw cause;

      succeeded(run, `refused:${name}`);
    }

    await assertCountsMatchSource(run, `seed ${seed} step ${step}: ${name} on ${event.label}`);
  }

  return run.succeeded;
}

test("every count equals a recount from source documents after every step of random mixed sequences, on pre-existing and new Events", async () => {
  const ran = new Map<string, number>();

  for (const seed of SEEDS) {
    for (const [name, count] of await runSeed(seed)) {
      ran.set(name, (ran.get(name) ?? 0) + count);
    }
  }

  const unexercised = Object.keys(OPERATIONS).filter(
    (name) => name !== "payHold" && name !== "register" && (ran.get(name) ?? 0) === 0,
  );

  expect(unexercised).toEqual([]);
  expect(ran.get("register")).toBeGreaterThan(0);
  expect(ran.get("hold")).toBeGreaterThan(0);
  expect(ran.get("payHold:registered")).toBeGreaterThan(0);
}, 120_000);
