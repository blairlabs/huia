/// <reference types="vite/client" />
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import type { FunctionArgs } from "convex/server";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { z } from "zod";
import { api, internal } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import schema from "@/convex/schema";
import { holdSeat, releaseSeat } from "@/convex/checkouts/seatHold";
import {
  insertAdmin,
  insertEvent,
  insertOrganization,
  insertRegistration,
  joinWaitlistVerified,
  nextSubmissionKey,
  prepareVerified,
  registerVerified,
} from "@/convex/test/huiaFixtures.testHelper";
import {
  deriveWaitlistNotificationState,
  NOTIFICATION_BATCH_LIMIT,
  transitionWaitlistNotification,
} from "@/convex/waitlist";
import type { WaitlistNotificationState } from "@/convex/waitlist";
import type { TestConvexApp } from "@/convex/test/huiaFixtures.testHelper";
import { conflictingWrites, recordDatabaseAccess } from "@/convex/test/occ.testHelper";
import { addRegistrationCounts, readRegistrationCounts } from "@/convex/lib/registrationCounts";
import { confirmRegistration } from "@/convex/lib/registrations";
import { personIndexFields } from "@/convex/lib/tablePages";
import { captureLogLines, loggedLines } from "@/convex/lib/log.testHelper";
import { itemAt } from "@/shared/item-at-test-helper";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

async function seedWaitlist(t: TestConvexApp, entriesPerEvent: number) {
  return await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const { user } = await insertAdmin(ctx, org._id);
    const events: Doc<"events">[] = [];
    const entryIds = [];

    for (const slug of ["first-event", "second-event"]) {
      const event = await insertEvent(ctx, { orgId: org._id, slug, status: "waitlist" });
      await addRegistrationCounts(ctx, event._id, { waitlistCount: entriesPerEvent });
      events.push(event);
      const ids = [];

      for (let index = 0; index < entriesPerEvent; index += 1) {
        ids.push(
          await ctx.db.insert("waitlistEntries", {
            eventId: event._id,
            name: `Entry ${index}`,
            email: `${slug}-${index}@example.com`,
            ...personIndexFields(`Entry ${index}`, `${slug}-${index}@example.com`),
            updatedAt: Date.now(),
          }),
        );
      }

      entryIds.push(ids);
    }

    return { identity: { subject: user.subject }, events, entryIds };
  });
}

test("removeMany deletes the entries once each and lowers the waitlist count", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity, events, entryIds } = await seedWaitlist(t, 3);
  const firstEventEntryIds = itemAt(entryIds, 0);
  const first = itemAt(firstEventEntryIds, 0);
  const second = itemAt(firstEventEntryIds, 1);

  await t
    .withIdentity(identity)
    .mutation(api.waitlist.removeMany, { entryIds: [first, second, first] });

  const { counts, remaining } = await t.run(async (ctx) => ({
    counts: await readRegistrationCounts(ctx, itemAt(events, 0)._id),
    remaining: await ctx.db
      .query("waitlistEntries")
      .withIndex("by_event", (q) => q.eq("eventId", itemAt(events, 0)._id))
      .take(10),
  }));

  expect(remaining).toHaveLength(1);
  expect(counts.waitlistCount).toBe(1);
});

test("removeMany refuses a caller who is not a member", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { entryIds } = await seedWaitlist(t, 2);

  await expect(
    t
      .withIdentity({ subject: "someone-else" })
      .mutation(api.waitlist.removeMany, { entryIds: itemAt(entryIds, 0) }),
  ).rejects.toThrow("You do not have access to this organisation");
});

test("removeMany refuses entries from different events", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity, entryIds } = await seedWaitlist(t, 2);

  await expect(
    t.withIdentity(identity).mutation(api.waitlist.removeMany, {
      entryIds: [itemAt(itemAt(entryIds, 0), 0), itemAt(itemAt(entryIds, 1), 0)],
    }),
  ).rejects.toThrow("Waitlist entries must belong to the same event");
});

test("importBatch reports a row's attendee error as readable text", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity, events } = await seedWaitlist(t, 0);

  const result = await t.withIdentity(identity).mutation(api.waitlist.importBatch, {
    eventId: itemAt(events, 0)._id,
    rows: [
      { rowNumber: 2, name: "Ana", email: "not-an-email" },
      { rowNumber: 3, name: " ", email: "blank@example.com" },
    ],
  });

  expect(result.failed).toEqual([
    { rowNumber: 2, email: "not-an-email", reason: "A valid email is required" },
    { rowNumber: 3, email: "blank@example.com", reason: "Name is required" },
  ]);
});

test("join rejects an invalid email with the shared Zod error shape", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { events } = await seedWaitlist(t, 0);

  await expect(
    joinWaitlistVerified(t, { eventSlug: itemAt(events, 0).slug, name: "Ana", email: "nope" }),
  ).rejects.toMatchObject({
    data: { ZodError: [{ path: ["email"], message: "A valid email is required" }] },
  });
});

const idleNotification: WaitlistNotificationState = { kind: "idle" };
const queuedNotification: WaitlistNotificationState = { kind: "queued", queuedAt: 10 };

const notifiedNotification: WaitlistNotificationState = {
  kind: "notified",
  queuedAt: 10,
  notifiedAt: 20,
};

const failedNotification: WaitlistNotificationState = {
  kind: "failed",
  failure: { reason: "email-suppressed-bounce" },
};

test("notification states derive from the entry fields with notified winning", () => {
  expect(deriveWaitlistNotificationState({})).toEqual(idleNotification);
  expect(
    deriveWaitlistNotificationState({ notificationFailure: { reason: "email-suppressed-bounce" } }),
  ).toEqual(failedNotification);
  expect(
    deriveWaitlistNotificationState({
      notificationQueuedAt: 10,
      notificationFailure: { reason: "email-suppressed-bounce" },
    }),
  ).toEqual(queuedNotification);
  expect(deriveWaitlistNotificationState({ notificationQueuedAt: 10, notifiedAt: 20 })).toEqual(
    notifiedNotification,
  );
});

test("queue moves idle and failed entries to queued", () => {
  for (const state of [idleNotification, failedNotification]) {
    expect(transitionWaitlistNotification(state, { type: "notification-queued", at: 30 })).toEqual({
      outcome: "applied",
      state: { kind: "queued", queuedAt: 30 },
      fields: {
        notificationQueuedAt: 30,
        notifiedAt: undefined,
        notificationFailure: undefined,
        notificationError: undefined,
        updatedAt: 30,
      },
    });
  }
});

test("queue ignores entries that are queued or notified", () => {
  for (const state of [queuedNotification, notifiedNotification]) {
    expect(transitionWaitlistNotification(state, { type: "notification-queued", at: 30 })).toEqual({
      outcome: "ignored",
      state,
    });
  }
});

test("email-handed-off moves a matching queued entry to notified", () => {
  expect(
    transitionWaitlistNotification(queuedNotification, {
      type: "email-handed-off",
      at: 40,
      queuedAt: 10,
    }),
  ).toEqual({
    outcome: "applied",
    state: { kind: "notified", queuedAt: 10, notifiedAt: 40 },
    fields: {
      notificationQueuedAt: 10,
      notifiedAt: 40,
      notificationFailure: undefined,
      notificationError: undefined,
      updatedAt: 40,
    },
  });
});

test("email-handed-off ignores a stale queue stamp or an entry that is not queued", () => {
  const stale = { type: "email-handed-off", at: 40, queuedAt: 11 } as const;

  expect(transitionWaitlistNotification(queuedNotification, stale)).toEqual({
    outcome: "ignored",
    state: queuedNotification,
  });
  expect(
    transitionWaitlistNotification(notifiedNotification, {
      type: "email-handed-off",
      at: 40,
      queuedAt: 10,
    }),
  ).toEqual({ outcome: "ignored", state: notifiedNotification });
  expect(
    transitionWaitlistNotification(idleNotification, {
      type: "email-handed-off",
      at: 40,
      queuedAt: 10,
    }),
  ).toEqual({ outcome: "ignored", state: idleNotification });
});

test("send-failed records the failure only for the queue it was sent from", () => {
  const failure = { reason: "email-not-queued" } as const;

  expect(
    transitionWaitlistNotification(queuedNotification, {
      type: "send-failed",
      at: 50,
      queuedAt: 10,
      failure,
    }),
  ).toEqual({
    outcome: "applied",
    state: { kind: "failed", failure },
    fields: {
      notificationQueuedAt: undefined,
      notifiedAt: undefined,
      notificationFailure: failure,
      notificationError: undefined,
      updatedAt: 50,
    },
  });

  for (const [state, queuedAt] of [
    [notifiedNotification, 10],
    [idleNotification, 10],
    [queuedNotification, 5],
  ] as const) {
    expect(
      transitionWaitlistNotification(state, { type: "send-failed", at: 50, queuedAt, failure }),
    ).toEqual({ outcome: "ignored", state });
  }
});

test("release returns an entry to idle only from the queue it was sent from", () => {
  expect(
    transitionWaitlistNotification(queuedNotification, {
      type: "queue-released",
      at: 60,
      queuedAt: 10,
    }),
  ).toEqual({
    outcome: "applied",
    state: idleNotification,
    fields: {
      notificationQueuedAt: undefined,
      notifiedAt: undefined,
      notificationFailure: undefined,
      notificationError: undefined,
      updatedAt: 60,
    },
  });

  for (const [state, queuedAt] of [
    [idleNotification, 10],
    [notifiedNotification, 10],
    [failedNotification, 10],
    [queuedNotification, 5],
  ] as const) {
    expect(
      transitionWaitlistNotification(state, { type: "queue-released", at: 60, queuedAt }),
    ).toEqual({ outcome: "ignored", state });
  }
});

test("email-changed resets every notification state to idle", () => {
  for (const state of [
    idleNotification,
    queuedNotification,
    notifiedNotification,
    failedNotification,
  ]) {
    expect(transitionWaitlistNotification(state, { type: "email-changed", at: 70 })).toEqual({
      outcome: "applied",
      state: idleNotification,
      fields: {
        notificationQueuedAt: undefined,
        notifiedAt: undefined,
        notificationFailure: undefined,
        notificationError: undefined,
        updatedAt: 70,
      },
    });
  }
});

test("rejoined resets a notified entry to idle and ignores every other state", () => {
  expect(
    transitionWaitlistNotification(notifiedNotification, { type: "rejoined", at: 80 }),
  ).toEqual({
    outcome: "applied",
    state: idleNotification,
    fields: {
      notificationQueuedAt: undefined,
      notifiedAt: undefined,
      notificationFailure: undefined,
      notificationError: undefined,
      updatedAt: 80,
    },
  });

  for (const state of [idleNotification, queuedNotification, failedNotification]) {
    expect(transitionWaitlistNotification(state, { type: "rejoined", at: 80 })).toEqual({
      outcome: "ignored",
      state,
    });
  }
});

test("queueNotificationBatch reaches an idle entry behind a full batch of notified entries", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);

  const seeded = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const event = await insertEvent(ctx, { orgId: org._id, status: "open" });

    for (let index = 0; index < NOTIFICATION_BATCH_LIMIT; index += 1) {
      await ctx.db.insert("waitlistEntries", {
        eventId: event._id,
        name: `Notified ${index}`,
        email: `notified-${index}@example.com`,
        ...personIndexFields(`Notified ${index}`, `notified-${index}@example.com`),
        notifiedAt: 1_000,
        updatedAt: 1_000,
      });
    }

    const idleId = await ctx.db.insert("waitlistEntries", {
      eventId: event._id,
      name: "Idle",
      email: "idle@example.com",
      ...personIndexFields("Idle", "idle@example.com"),
      updatedAt: 1_000,
    });

    return { event, idleId };
  });

  await t.mutation(internal.waitlist.queueNotificationBatch, {
    eventId: seeded.event._id,
    reason: "registration-opened",
  });

  const idle = await t.run(async (ctx) => await ctx.db.get("waitlistEntries", seeded.idleId));

  expect(idle?.notificationQueuedAt).toBeTypeOf("number");
});

test("changing an entry's email resets a notified entry to idle", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity, entryIds } = await seedWaitlist(t, 1);
  const entryId = itemAt(itemAt(entryIds, 0), 0);

  await t.run(async (ctx) => {
    await ctx.db.patch("waitlistEntries", entryId, {
      notificationQueuedAt: 1_000,
      notifiedAt: 2_000,
      notificationError: "Bounced",
      updatedAt: 2_000,
    });
  });

  await t.withIdentity(identity).mutation(api.waitlist.update, {
    entryId,
    name: "Entry 0",
    email: "renamed@example.com",
  });

  const entry = await t.run(async (ctx) => await ctx.db.get("waitlistEntries", entryId));

  expect(entry?.email).toBe("renamed@example.com");
  expect(entry?.notificationQueuedAt).toBeUndefined();
  expect(entry?.notifiedAt).toBeUndefined();
  expect(entry?.notificationError).toBeUndefined();
});

test("renaming an entry keeps its notification state", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity, entryIds } = await seedWaitlist(t, 1);
  const entryId = itemAt(itemAt(entryIds, 0), 0);

  await t.run(async (ctx) => {
    await ctx.db.patch("waitlistEntries", entryId, {
      notificationQueuedAt: 1_000,
      notifiedAt: 2_000,
      updatedAt: 2_000,
    });
  });

  await t.withIdentity(identity).mutation(api.waitlist.update, {
    entryId,
    name: "Renamed Entry",
    email: "first-event-0@example.com",
  });

  const entry = await t.run(async (ctx) => await ctx.db.get("waitlistEntries", entryId));

  expect(entry?.name).toBe("Renamed Entry");
  expect(entry?.notificationQueuedAt).toBe(1_000);
  expect(entry?.notifiedAt).toBe(2_000);
});

async function seedFullEvent(
  t: TestConvexApp,
  entry?: Partial<Pick<Doc<"waitlistEntries">, "notificationQueuedAt" | "notifiedAt">>,
) {
  return await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const { user } = await insertAdmin(ctx, org._id);
    const event = await insertEvent(ctx, { orgId: org._id, status: "open", capacity: 1 });
    const { registration } = await insertRegistration(ctx, { event });

    const entryId = await ctx.db.insert("waitlistEntries", {
      eventId: event._id,
      name: "Waiting",
      email: "waiting@example.com",
      ...personIndexFields("Waiting", "waiting@example.com"),
      updatedAt: 1_000,
      ...entry,
    });

    await addRegistrationCounts(ctx, event._id, { waitlistCount: 1 });

    return { identity: { subject: user.subject }, event, registration, entryId };
  });
}

async function scheduledArgs(t: TestConvexApp, functionName: string) {
  return await t.run(async (ctx) =>
    (await ctx.db.system.query("_scheduled_functions").take(100))
      .filter((job) => job.state.kind === "pending" && job.name.endsWith(functionName))
      .flatMap((job): unknown[] => job.args),
  );
}

/** The Waitlist Entries in every opening batch waiting to be sent, in order. */
async function batchedEntryIds(t: TestConvexApp) {
  return z
    .array(z.object({ entryIds: z.array(z.string()) }))
    .parse(await scheduledArgs(t, "sendWaitlistOpenBatch"))
    .flatMap((batch) => batch.entryIds);
}

test("join adds a person to the Waitlist of an open Event that is Full", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { event } = await seedFullEvent(t);

  const result = await joinWaitlistVerified(t, {
    eventSlug: event.slug,
    name: "Ana",
    email: "ana@example.com",
  });

  const counts = await t.run(async (ctx) => await readRegistrationCounts(ctx, event._id));

  expect(result.alreadyJoined).toBe(false);
  expect(counts.waitlistCount).toBe(2);
});

test("join turns a person away when an open Event has a free spot", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);

  const event = await t.run(
    async (ctx) =>
      await insertEvent(ctx, {
        orgId: (await insertOrganization(ctx))._id,
        status: "open",
        capacity: 1,
      }),
  );

  await expect(
    joinWaitlistVerified(t, { eventSlug: event.slug, name: "Ana", email: "ana@example.com" }),
  ).rejects.toThrow("A spot is available. Register now.");
});

test("join turns a person away from a Closed Event", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);

  const event = await t.run(
    async (ctx) =>
      await insertEvent(ctx, { orgId: (await insertOrganization(ctx))._id, status: "closed" }),
  );

  await expect(
    joinWaitlistVerified(t, { eventSlug: event.slug, name: "Ana", email: "ana@example.com" }),
  ).rejects.toThrow("Waitlist is not open for this event");
});

test("joining again after the spot email puts the entry back in the queue", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);

  const { event, entryId } = await seedFullEvent(t, {
    notificationQueuedAt: 1_000,
    notifiedAt: 2_000,
  });

  const result = await joinWaitlistVerified(t, {
    eventSlug: event.slug,
    name: "Waiting",
    email: "waiting@example.com",
  });

  const entry = await t.run(async (ctx) => await ctx.db.get("waitlistEntries", entryId));

  expect(result.alreadyJoined).toBe(true);
  expect(entry?.notifiedAt).toBeUndefined();
  expect(entry?.notificationQueuedAt).toBeUndefined();
});

test("deleting a Registration on a Full Event emails its Waitlist that a spot opened", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity, event, registration, entryId } = await seedFullEvent(t);

  await t
    .withIdentity(identity)
    .mutation(api.registrations.remove, { registrationId: registration._id });

  expect(await scheduledArgs(t, "queueNotificationBatch")).toEqual([
    { eventId: event._id, reason: "spot-opened" },
  ]);

  await t.mutation(internal.waitlist.queueNotificationBatch, {
    eventId: event._id,
    reason: "spot-opened",
  });

  expect(await scheduledArgs(t, "sendWaitlistOpenBatch")).toEqual([
    expect.objectContaining({
      entryIds: [entryId],
      reason: "spot-opened",
      notificationQueuedAt: expect.any(Number),
    }),
  ]);
});

test("raising Capacity on a Full Event emails its Waitlist that a spot opened", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity, event } = await seedFullEvent(t);

  await t
    .withIdentity(identity)
    .mutation(api.events.edit.update, { eventId: event._id, capacity: 2 });

  expect(await scheduledArgs(t, "queueNotificationBatch")).toEqual([
    { eventId: event._id, reason: "spot-opened" },
  ]);
});

test("releasing a Seat hold on a Full Event emails its Waitlist that a spot opened", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);

  const event = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const seeded = await insertEvent(ctx, { orgId: org._id, status: "open", capacity: 1 });

    await ctx.db.insert("waitlistEntries", {
      eventId: seeded._id,
      name: "Waiting",
      email: "waiting@example.com",
      ...personIndexFields("Waiting", "waiting@example.com"),
      updatedAt: 1_000,
    });
    await addRegistrationCounts(ctx, seeded._id, { waitlistCount: 1 });
    await holdSeat(ctx, seeded._id);

    return seeded;
  });

  expect(await scheduledArgs(t, "queueNotificationBatch")).toEqual([]);

  await t.run(async (ctx) => await releaseSeat(ctx, event._id));

  expect(await scheduledArgs(t, "queueNotificationBatch")).toEqual([
    { eventId: event._id, reason: "spot-opened" },
  ]);
});

test("queueNotificationBatch emails nobody while the Event is Full", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { event, entryId } = await seedFullEvent(t);

  await t.mutation(internal.waitlist.queueNotificationBatch, {
    eventId: event._id,
    reason: "registration-opened",
  });

  const entry = await t.run(async (ctx) => await ctx.db.get("waitlistEntries", entryId));

  expect(entry?.notificationQueuedAt).toBeUndefined();
  expect(await scheduledArgs(t, "sendWaitlistOpenBatch")).toEqual([]);
});

test("opening registrations on a Full Event leaves its Waitlist waiting", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity, event } = await seedFullEvent(t);

  await t.run(async (ctx) => await ctx.db.patch("events", event._id, { status: "closed" }));
  await t.withIdentity(identity).mutation(api.events.lifecycle.setStatus, {
    eventId: event._id,
    from: "closed",
    status: "open",
  });

  expect(await scheduledArgs(t, "queueNotificationBatch")).toEqual([]);
});

test("opening an Event counts every un-notified Waitlist entry and leaves the queueing to the batch", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity, events, entryIds } = await seedWaitlist(t, NOTIFICATION_BATCH_LIMIT + 2);

  await t.run(
    async (ctx) =>
      await ctx.db.patch("waitlistEntries", itemAt(itemAt(entryIds, 0), 0), {
        notifiedAt: 1_000,
        updatedAt: 1_000,
      }),
  );

  const result = await t.withIdentity(identity).mutation(api.events.lifecycle.setStatus, {
    eventId: itemAt(events, 0)._id,
    from: "waitlist",
    status: "open",
  });

  expect(result.emailsQueued).toBe(NOTIFICATION_BATCH_LIMIT + 1);
  expect(await scheduledArgs(t, "queueNotificationBatch")).toEqual([
    { eventId: itemAt(events, 0)._id, reason: "registration-opened" },
  ]);
});

async function seedOpenWaitlist(t: TestConvexApp, emails: readonly string[]) {
  return await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const { user } = await insertAdmin(ctx, org._id);
    const event = await insertEvent(ctx, { orgId: org._id, status: "open" });
    const entryIds = [];

    for (const email of emails) {
      entryIds.push(
        await ctx.db.insert("waitlistEntries", {
          eventId: event._id,
          name: email,
          email,
          ...personIndexFields(email, email),
          updatedAt: 1_000,
        }),
      );
    }

    await addRegistrationCounts(ctx, event._id, { waitlistCount: emails.length });

    return { identity: { subject: user.subject }, event, entryIds };
  });
}

test("editing a Waitlist entry's email queues only that entry, not older idle ones", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);

  const { identity, entryIds } = await seedOpenWaitlist(t, [
    "older@example.com",
    "edited@example.com",
  ]);

  const olderId = itemAt(entryIds, 0);
  const editedId = itemAt(entryIds, 1);

  const result = await t.withIdentity(identity).mutation(api.waitlist.update, {
    entryId: editedId,
    email: "new@example.com",
  });

  const older = await t.run(async (ctx) => await ctx.db.get("waitlistEntries", olderId));

  expect(result).toMatchObject({ emailsQueued: 1, entry: { notificationStatus: "queued" } });
  expect(older?.notificationQueuedAt).toBeUndefined();
  expect(await scheduledArgs(t, "sendWaitlistOpenBatch")).toEqual([
    expect.objectContaining({
      entryIds: [editedId],
      reason: "registration-opened",
      notificationQueuedAt: expect.any(Number),
    }),
  ]);
});

test("a rescheduled queueNotificationBatch moves past entries whose emails failed", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);

  const { event, entryIds } = await seedOpenWaitlist(
    t,
    Array.from(
      { length: NOTIFICATION_BATCH_LIMIT + 2 },
      (_, index) => `entry-${index}@example.com`,
    ),
  );

  const batch = { eventId: event._id, reason: "registration-opened" as const };

  await t.mutation(internal.waitlist.queueNotificationBatch, batch);

  const sends = await scheduledArgs(t, "sendWaitlistOpenBatch");

  expect(sends).toHaveLength(1);

  // SAFETY: Convex types a job's stored arguments as `any[]`; this job is `sendWaitlistOpenBatch`, whose validator checked them when it was scheduled.
  // eslint-disable-next-line typescript/no-unsafe-type-assertion -- see above.
  const firstBatch = itemAt(sends, 0) as FunctionArgs<
    typeof internal.communications.emails.sendWaitlistOpenBatch
  >;

  expect(firstBatch.entryIds).toEqual(entryIds.slice(0, NOTIFICATION_BATCH_LIMIT));

  await t.mutation(internal.waitlist.markNotificationsFailed, {
    entryIds: firstBatch.entryIds,
    notificationQueuedAt: firstBatch.notificationQueuedAt,
    failure: { reason: "email-not-configured" },
  });
  await t.mutation(internal.waitlist.finishNotificationBatch, firstBatch);

  const rescheduled = itemAt(await scheduledArgs(t, "queueNotificationBatch"), 0);

  await t.mutation(internal.waitlist.queueNotificationBatch, {
    ...batch,
    ...z.object({ cursor: z.string().optional() }).parse(rescheduled),
  });

  const statuses = await t.run(
    async (ctx) =>
      await Promise.all(
        entryIds.map(async (entryId) => {
          const entry = await ctx.db.get("waitlistEntries", entryId);

          return entry && deriveWaitlistNotificationState(entry).kind;
        }),
      ),
  );

  expect(statuses).toEqual([
    ...Array.from({ length: NOTIFICATION_BATCH_LIMIT }, () => "failed"),
    "queued",
    "queued",
  ]);
  expect(await scheduledArgs(t, "queueNotificationBatch")).toEqual([rescheduled]);
});

test("no Waitlist entry is emailed twice when an import and the batch both run", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity, event, entryIds } = await seedOpenWaitlist(t, ["older@example.com"]);

  const imported = await t.withIdentity(identity).mutation(api.waitlist.importBatch, {
    eventId: event._id,
    rows: [
      { rowNumber: 1, name: "Ana", email: "ana@example.com" },
      { rowNumber: 2, name: "Bo", email: "bo@example.com" },
    ],
  });

  expect(imported.emailsQueued).toBe(2);
  expect(imported.created.map((row) => row.notificationStatus)).toEqual(["queued", "queued"]);

  await t.mutation(internal.waitlist.queueNotificationBatch, {
    eventId: event._id,
    reason: "registration-opened",
  });

  const emailed = await batchedEntryIds(t);

  expect(emailed.toSorted()).toEqual(
    [...imported.created.map((row) => row.waitlistEntryId), itemAt(entryIds, 0)].toSorted(),
  );
});

test("a stale send job cannot release or fail a newer queue", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { entryIds } = await seedOpenWaitlist(t, ["ana@example.com"]);
  const entryId = itemAt(entryIds, 0);

  await t.run(
    async (ctx) => await ctx.db.patch("waitlistEntries", entryId, { notificationQueuedAt: 2_000 }),
  );

  await t.mutation(internal.waitlist.releaseQueuedNotification, {
    entryId,
    notificationQueuedAt: 1_000,
  });
  await t.mutation(internal.waitlist.markNotificationFailed, {
    entryId,
    notificationQueuedAt: 1_000,
    failure: { reason: "email-not-queued" },
  });
  await t.action(internal.communications.emails.sendWaitlistOpen, {
    entryId,
    reason: "registration-opened",
    notificationQueuedAt: 1_000,
  });

  const entry = await t.run(async (ctx) => await ctx.db.get("waitlistEntries", entryId));

  expect(entry).toMatchObject({ notificationQueuedAt: 2_000 });
  expect(entry?.notificationFailure).toBeUndefined();
});

test("a send job releases its entry when the Event has closed", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { event, entryIds } = await seedOpenWaitlist(t, ["ana@example.com"]);
  const entryId = itemAt(entryIds, 0);

  await t.run(async (ctx) => {
    await ctx.db.patch("waitlistEntries", entryId, { notificationQueuedAt: 2_000 });
    await ctx.db.patch("events", event._id, { status: "closed" });
  });

  await t.action(internal.communications.emails.sendWaitlistOpen, {
    entryId,
    reason: "registration-opened",
    notificationQueuedAt: 2_000,
  });

  const entry = await t.run(async (ctx) => await ctx.db.get("waitlistEntries", entryId));

  expect(entry?.notificationQueuedAt).toBeUndefined();
  expect(entry?.notificationFailure).toBeUndefined();
});

test("queueWaitlistOpenEmail records EmailConfigError on the Waitlist Entry instead of throwing", async () => {
  vi.stubEnv("CONVEX_CLOUD_URL", "https://example.convex.cloud");
  vi.stubEnv("RESEND_API_KEY", "");
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});

  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { entryIds } = await seedOpenWaitlist(t, ["ana@example.com"]);
  const entryId = itemAt(entryIds, 0);

  await t.run(
    async (ctx) => await ctx.db.patch("waitlistEntries", entryId, { notificationQueuedAt: 2_000 }),
  );

  await t.mutation(internal.waitlist.queueWaitlistOpenEmail, {
    entryId,
    email: "ana@example.com",
    notificationQueuedAt: 2_000,
    recipientName: "Ana",
    replyTo: null,
    subject: "Spots are open",
    html: "<p>Open</p>",
  });

  expect(loggedLines(logged)).toContainEqual(
    expect.objectContaining({
      message: "Waitlist open email could not be queued",
      entryId,
      operation: "prepareEmail",
      reason: "TransportNotConfigured",
    }),
  );

  const entry = await t.run(async (ctx) => await ctx.db.get("waitlistEntries", entryId));

  expect(entry?.notificationFailure).toEqual({ reason: "email-not-configured" });
  expect(entry?.notificationError).toBeUndefined();
  expect(entry?.notificationQueuedAt).toBeUndefined();
});

test("sendWaitlistOpen logs once and marks the entry failed when email is not configured", async () => {
  vi.stubEnv("CONVEX_CLOUD_URL", "https://example.convex.cloud");
  vi.stubEnv("RESEND_API_KEY", "");

  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { entryIds } = await seedOpenWaitlist(t, ["ana@example.com"]);
  const entryId = itemAt(entryIds, 0);

  await t.run(
    async (ctx) => await ctx.db.patch("waitlistEntries", entryId, { notificationQueuedAt: 2_000 }),
  );

  const logs = captureLogLines();

  await t.action(internal.communications.emails.sendWaitlistOpen, {
    entryId,
    reason: "registration-opened",
    notificationQueuedAt: 2_000,
  });

  expect(logs()).toEqual([
    { level: "error", message: expect.stringContaining("Set RESEND_API_KEY"), entryId },
  ]);

  const entry = await t.run(async (ctx) => await ctx.db.get("waitlistEntries", entryId));

  expect(entry?.notificationFailure).toEqual({ reason: "email-not-configured" });
});

test("sendWaitlistOpen marks the entry failed as not queued and rethrows unexpected defects", async () => {
  vi.stubEnv("CONVEX_CLOUD_URL", "https://example.convex.cloud");
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.spyOn(console, "error").mockImplementation(() => {});

  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { entryIds } = await seedOpenWaitlist(t, ["ana@example.com"]);
  const entryId = itemAt(entryIds, 0);

  await t.run(
    async (ctx) => await ctx.db.patch("waitlistEntries", entryId, { notificationQueuedAt: 2_000 }),
  );

  await expect(
    t.action(internal.communications.emails.sendWaitlistOpen, {
      entryId,
      reason: "registration-opened",
      notificationQueuedAt: 2_000,
    }),
  ).rejects.toThrow("resend");

  const entry = await t.run(async (ctx) => await ctx.db.get("waitlistEntries", entryId));

  expect(entry?.notificationQueuedAt).toBeUndefined();
  expect(entry?.notificationFailure).toEqual({ reason: "email-not-queued" });
  expect(entry?.notificationError).toBeUndefined();
});

async function waitlistAsShown(
  t: TestConvexApp,
  { identity, event }: { identity: { subject: string }; event: Doc<"events"> },
) {
  const asAdmin = t.withIdentity(identity);

  const [entries, shown] = await Promise.all([
    asAdmin.query(api.waitlist.exportPage, {
      eventId: event._id,
      paginationOpts: { numItems: 100, cursor: null },
    }),
    asAdmin.query(api.events.queries.getById, { eventId: event._id }),
  ]);

  return { emails: entries.page.map((entry) => entry.email), count: shown?.waitlistCount };
}

test("registering takes a person off the Waitlist without telling the organiser an entry was deleted", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const seeded = await seedOpenWaitlist(t, ["ana@example.com", "ben@example.com"]);

  await t.run(async (ctx) => {
    await ctx.db.insert("notifications", {
      orgId: seeded.event.orgId,
      enabledEvents: ["waitlist.entry_deleted"],
      connection: { channel: "discord", webhookUrl: "https://discord.com/api/webhooks/1/token" },
      verification: { kind: "none" },
      updatedAt: 1_000,
    });
  });

  await registerVerified(t, {
    eventSlug: seeded.event.slug,
    attendeeName: "Ana",
    attendeeEmail: " Ana@Example.com ",
    answers: {},
  });

  expect(await waitlistAsShown(t, seeded)).toEqual({ emails: ["ben@example.com"], count: 1 });

  await t.mutation(internal.waitlist.queueNotificationBatch, {
    eventId: seeded.event._id,
    reason: "spot-opened",
  });

  expect(await scheduledArgs(t, "sendWaitlistOpenBatch")).toMatchObject([
    { entryIds: [itemAt(seeded.entryIds, 1)] },
  ]);
  expect(await scheduledArgs(t, "deliver")).toEqual([]);
});

test("a Waitlist email already queued is not sent once the person registers", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const seeded = await seedOpenWaitlist(t, ["ana@example.com"]);
  const entryId = itemAt(seeded.entryIds, 0);

  const email = { entryId, notificationQueuedAt: 2_000 };

  await t.run(async (ctx) => {
    await ctx.db.patch("waitlistEntries", entryId, { notificationQueuedAt: 2_000 });
  });

  expect(await t.query(internal.communications.emailData.waitlistOpenData, email)).not.toBeNull();

  await registerVerified(t, {
    eventSlug: seeded.event.slug,
    attendeeName: "Ana",
    attendeeEmail: "ana@example.com",
    answers: {},
  });

  expect(await t.query(internal.communications.emailData.waitlistOpenData, email)).toBeNull();
});

test("a Checkout leaves the person on the Waitlist until it is paid", async () => {
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_fixture");
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const seeded = await seedOpenWaitlist(t, ["ana@example.com"]);

  await t.run(async (ctx) => {
    await ctx.db.patch("events", seeded.event._id, { ticketPriceCents: 2_500 });
  });

  const prepared = await prepareVerified(t, {
    eventSlug: seeded.event.slug,
    attendeeName: "Ana",
    attendeeEmail: "ana@example.com",
    answers: {},
    submissionKey: nextSubmissionKey(),
  });

  if (prepared.kind !== "paid") throw new Error("Expected a paid Checkout");

  expect(await waitlistAsShown(t, seeded)).toEqual({ emails: ["ana@example.com"], count: 1 });

  await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId: prepared.checkoutId,
    stripeSessionId: "cs_waiting",
  });
  await t.mutation(internal.checkouts.lifecycle.complete, { stripeSessionId: "cs_waiting" });

  expect(await waitlistAsShown(t, seeded)).toEqual({ emails: [], count: 0 });
});

test("importing Participants takes each new one off the Waitlist", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);

  const seeded = await seedOpenWaitlist(t, [
    "ana@example.com",
    "ben@example.com",
    "cam@example.com",
  ]);

  const result = await t.withIdentity(seeded.identity).mutation(api.registrations.importBatch, {
    eventId: seeded.event._id,
    rows: ["Ana@example.com", "ben@example.com", "new@example.com"].map((attendeeEmail, index) => ({
      rowNumber: index + 2,
      attendeeName: "Imported",
      attendeeEmail,
      answers: {},
    })),
    sendConfirmationEmails: false,
  });

  expect(result.created).toHaveLength(3);
  expect(await waitlistAsShown(t, seeded)).toEqual({ emails: ["cam@example.com"], count: 1 });
});

test("giving a Ticket to someone on the Waitlist by editing its email takes them off", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const seeded = await seedOpenWaitlist(t, ["ana@example.com"]);

  const { registration } = await t.run(
    async (ctx) => await insertRegistration(ctx, { event: seeded.event }),
  );

  await t.withIdentity(seeded.identity).mutation(api.registrations.update, {
    registrationId: registration._id,
    attendeeEmail: "ana@example.com",
  });

  expect(await waitlistAsShown(t, seeded)).toEqual({ emails: [], count: 0 });
});

test("a person whose Registration was removed can join the Waitlist again", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const seeded = await seedOpenWaitlist(t, ["ana@example.com"]);

  const { registrationId } = await registerVerified(t, {
    eventSlug: seeded.event.slug,
    attendeeName: "Ana",
    attendeeEmail: "ana@example.com",
    answers: {},
  });

  await t.withIdentity(seeded.identity).mutation(api.registrations.remove, { registrationId });
  await t.run(async (ctx) => {
    await ctx.db.patch("events", seeded.event._id, { capacity: 1 });
    await insertRegistration(ctx, { event: seeded.event });
  });

  const joined = await joinWaitlistVerified(t, {
    eventSlug: seeded.event.slug,
    name: "Ana",
    email: "ana@example.com",
  });

  expect(joined.alreadyJoined).toBe(false);
  expect(await waitlistAsShown(t, seeded)).toEqual({ emails: ["ana@example.com"], count: 1 });
});

test("people leaving the Waitlist of an unlimited Event as they register do not make each other retry", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const emails = ["ana@example.com", "ben@example.com"];
  const seeded = await seedOpenWaitlist(t, emails);
  let shard = 0;

  const random = vi.spyOn(crypto, "getRandomValues").mockImplementation((array) => {
    if (array instanceof Uint32Array || array instanceof Uint8Array) array.fill(shard);

    return array;
  });

  const recorded = [];

  for (const email of emails) {
    shard += 1;
    recorded.push(
      await t.run(async (ctx) => {
        const recording = recordDatabaseAccess(ctx);

        await confirmRegistration(recording.ctx, {
          event: seeded.event,
          name: email,
          email,
          fieldValues: {},
        });

        return recording.access;
      }),
    );
  }

  random.mockRestore();

  expect(conflictingWrites(itemAt(recorded, 0), itemAt(recorded, 1))).toEqual([]);
  expect(conflictingWrites(itemAt(recorded, 1), itemAt(recorded, 0))).toEqual([]);
  expect(await waitlistAsShown(t, seeded)).toEqual({ emails: [], count: 0 });
});
