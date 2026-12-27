/// <reference types="vite/client" />
import { convexTest } from "@/convex/test/convexTest.testHelper";
import type { FunctionArgs } from "convex/server";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { api, internal } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { HAND_OFF_MAX_EMAILS } from "@/convex/communications/campaignHandOff";
import { captureLogLines } from "@/convex/lib/log.testHelper";
import { addRegistrationCounts } from "@/convex/lib/registrationCounts";
import { personIndexFields } from "@/convex/lib/tablePages";
import schema from "@/convex/schema";
import {
  insertAdmin,
  insertEvent,
  insertOrganization,
  insertRegistration,
} from "@/convex/test/huiaFixtures.testHelper";
import type { TestConvexApp } from "@/convex/test/huiaFixtures.testHelper";
import { deriveWaitlistNotificationState, NOTIFICATION_BATCH_LIMIT } from "@/convex/waitlist";
import { Resend } from "@convex-dev/resend";
import { runConvexAction } from "@/convex/lib/actionRuntime";
import { casesHandled } from "@/shared/defects";
import { emailWaitlistOpenBatch } from "@/convex/communications/emails";
import { renderWaitlistOpenEmail } from "@/convex/communications/emails/waitlistOpen";
import { emailId } from "@/convex/test/resend.testHelper";
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { itemAt } from "@/shared/item-at-test-helper";

type BatchSend = FunctionArgs<typeof internal.communications.emails.sendWaitlistOpenBatch>;

const modules = import.meta.glob([
  "./**/*.ts",
  "./**/*.tsx",
  "!./**/*.test.ts",
  "!./**/*.test.tsx",
]);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-28T09:00:00.000Z"));
  vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  vi.stubEnv("RESEND_API_KEY", "");
  vi.stubEnv("APP_URL", "https://tickets.example.com");
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

function address(index: number): string {
  return `person-${index}@example.com`;
}

function addresses(from: number, to: number): string[] {
  return Array.from({ length: to - from }, (_, offset) => address(from + offset));
}

/** Seeds an open Event whose Waitlist holds `size` people, who joined in the order of their index. */
async function seedWaitlist(size: number) {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);

  const seeded = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const { user } = await insertAdmin(ctx, org._id);
    const event = await insertEvent(ctx, { orgId: org._id, status: "open", capacity: 1000 });
    const entryIds: Id<"waitlistEntries">[] = [];

    for (let index = 0; index < size; index += 1) {
      entryIds.push(
        await ctx.db.insert("waitlistEntries", {
          eventId: event._id,
          name: `Person ${index}`,
          email: address(index),
          ...personIndexFields(`Person ${index}`, address(index)),
          updatedAt: Date.now(),
        }),
      );
    }

    await addRegistrationCounts(ctx, event._id, { waitlistCount: size });

    return { event, entryIds, identity: { subject: user.subject } };
  });

  return { t, ...seeded };
}

/** Queues the Waitlist's first batch, and returns what its send action was scheduled with. */
async function queueFirstBatch(t: TestConvexApp, eventId: Id<"events">): Promise<BatchSend> {
  await t.mutation(internal.waitlist.queueNotificationBatch, {
    eventId,
    reason: "registration-opened",
  });

  return await scheduledSend(t);
}

/** Returns the arguments of the only scheduled `sendWaitlistOpenBatch`, and cancels it so the test decides when it runs. */
async function scheduledSend(t: TestConvexApp): Promise<BatchSend> {
  return await t.run(async (ctx) => {
    const jobs = (await ctx.db.system.query("_scheduled_functions").take(200)).filter(
      (job) => job.state.kind === "pending" && job.name.endsWith("sendWaitlistOpenBatch"),
    );

    expect(jobs).toHaveLength(1);

    const job = itemAt(jobs, 0);

    await ctx.scheduler.cancel(job._id);

    // SAFETY: Convex types a job's stored arguments as `any[]`; this job is `sendWaitlistOpenBatch`, whose validator checked them when it was scheduled.
    // eslint-disable-next-line typescript/no-unsafe-type-assertion -- see above.
    return itemAt(job.args, 0) as BatchSend;
  });
}

/** What the send action hands off for the first `count` people in `batch`. */
function handOff(
  { eventId, notificationQueuedAt, entryIds }: BatchSend,
  count: number,
): FunctionArgs<typeof internal.waitlist.queueWaitlistOpenEmails> {
  return {
    eventId,
    notificationQueuedAt,
    emails: entryIds.slice(0, count).map((entryId, index) => ({
      entryId,
      email: address(index),
      recipientName: `Person ${index}`,
      replyTo: null,
      subject: "Open",
      html: "<p>Open</p>",
    })),
  };
}

async function pendingJobs(t: TestConvexApp, name: string): Promise<number> {
  return await t.run(
    async (ctx) =>
      (await ctx.db.system.query("_scheduled_functions").take(200)).filter(
        (job) => job.state.kind === "pending" && job.name.endsWith(name),
      ).length,
  );
}

/** Runs a batch's send action, calling `beforeRender` with each recipient's name before their email renders, so a test can change something mid-send or make one email fail. */
async function send(
  t: TestConvexApp,
  batch: BatchSend,
  beforeRender: (recipientName: string) => Promise<void> = () => Promise.resolve(),
): Promise<void> {
  await t.action(async (ctx) => {
    await runConvexAction(
      emailWaitlistOpenBatch(ctx, batch, async (props) => {
        await beforeRender(props.recipientName);

        return await renderWaitlistOpenEmail(props);
      }),
      casesHandled,
    );
  });
}

/** Runs the scheduled mutation that takes over a batch whose action never finished it. */
async function resume(t: TestConvexApp, { resumeJobId, ...batch }: BatchSend): Promise<void> {
  await t.run(async (ctx) => await ctx.scheduler.cancel(resumeJobId));
  await t.mutation(internal.waitlist.resumeNotificationBatch, batch);
}

/** Runs scheduled functions a second at a time, so an action finishes before the mutation that would resume its batch two minutes later is due. */
async function finishJobs(t: TestConvexApp): Promise<void> {
  await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(1000));
}

async function sentTo(t: TestConvexApp): Promise<string[]> {
  return await t.run(async (ctx) =>
    (await ctx.db.query("devOutbox").take(500)).map(
      (email) => /<(.+)>$/u.exec(email.to)?.[1] ?? email.to,
    ),
  );
}

async function statuses(t: TestConvexApp, entryIds: Id<"waitlistEntries">[]) {
  return await t.run(
    async (ctx) =>
      await Promise.all(
        entryIds.map(async (entryId) => {
          const entry = await ctx.db.get("waitlistEntries", entryId);

          return entry && deriveWaitlistNotificationState(entry).kind;
        }),
      ),
  );
}

async function readEntry(t: TestConvexApp, entryId: Id<"waitlistEntries">) {
  return await t.run(async (ctx) => await ctx.db.get("waitlistEntries", entryId));
}

function repeated(status: string, count: number): string[] {
  return Array.from({ length: count }, () => status);
}

test("a Waitlist longer than one batch is emailed once each, in the order people joined", async () => {
  const size = NOTIFICATION_BATCH_LIMIT * 2 + 3;
  const { t, event, entryIds } = await seedWaitlist(size);

  await t.mutation(internal.waitlist.queueNotificationBatch, {
    eventId: event._id,
    reason: "registration-opened",
  });
  await finishJobs(t);

  expect(await sentTo(t)).toEqual(addresses(0, size));
  expect(await statuses(t, entryIds)).toEqual(repeated("notified", size));
});

test("the next batch waits until the one before it has been sent", async () => {
  const { t, event } = await seedWaitlist(NOTIFICATION_BATCH_LIMIT + 1);
  const batch = await queueFirstBatch(t, event._id);

  expect(await pendingJobs(t, "queueNotificationBatch")).toBe(0);

  await send(t, batch);

  expect(await pendingJobs(t, "queueNotificationBatch")).toBe(1);
  expect(await pendingJobs(t, "resumeNotificationBatch")).toBe(0);
});

test("closing the Event mid-send stops the emails and releases everyone not yet emailed", async () => {
  const { t, event, entryIds } = await seedWaitlist(NOTIFICATION_BATCH_LIMIT + 5);
  const batch = await queueFirstBatch(t, event._id);

  await send(t, batch, async (name) => {
    if (name === `Person ${HAND_OFF_MAX_EMAILS + 2}`) {
      await t.run(async (ctx) => await ctx.db.patch("events", event._id, { status: "closed" }));
    }
  });
  await finishJobs(t);

  expect(await sentTo(t)).toEqual(addresses(0, HAND_OFF_MAX_EMAILS));
  expect(await statuses(t, entryIds)).toEqual([
    ...repeated("notified", HAND_OFF_MAX_EMAILS),
    ...repeated("idle", entryIds.length - HAND_OFF_MAX_EMAILS),
  ]);
});

test("an Event that fills mid-send stops after the emails already being rendered, and emails the rest when a spot opens", async () => {
  const { t, event, identity } = await seedWaitlist(HAND_OFF_MAX_EMAILS * 2 + 5);
  const batch = await queueFirstBatch(t, event._id);

  const registrationId = await t.run(async (ctx) => {
    const { registration } = await insertRegistration(ctx, { event });

    return registration._id;
  });

  await send(t, batch, async (name) => {
    if (name === `Person ${HAND_OFF_MAX_EMAILS + 2}`) {
      await t.run(async (ctx) => await ctx.db.patch("events", event._id, { capacity: 1 }));
    }
  });

  expect(await sentTo(t)).toEqual(addresses(0, HAND_OFF_MAX_EMAILS * 2));

  await t.withIdentity(identity).mutation(api.registrations.remove, { registrationId });
  await finishJobs(t);

  expect(await sentTo(t)).toEqual(addresses(0, HAND_OFF_MAX_EMAILS * 2 + 5));
});

test("reopening the Event before a stopped batch releases its entries still emails everyone once", async () => {
  const size = NOTIFICATION_BATCH_LIMIT + 5;
  const { t, event, entryIds } = await seedWaitlist(size);
  const batch = await queueFirstBatch(t, event._id);

  const setStatus = async (status: "open" | "closed") => {
    await t.run(async (ctx) => await ctx.db.patch("events", event._id, { status }));
  };

  await t.mutation(internal.waitlist.queueWaitlistOpenEmails, handOff(batch, 2));
  await setStatus("closed");

  expect(await t.mutation(internal.waitlist.queueWaitlistOpenEmails, handOff(batch, 3))).toEqual({
    stopped: true,
  });

  await setStatus("open");
  await t.mutation(internal.waitlist.queueNotificationBatch, {
    eventId: event._id,
    reason: "registration-opened",
  });
  await t.mutation(internal.waitlist.finishNotificationBatch, batch);
  await finishJobs(t);

  expect((await sentTo(t)).toSorted()).toEqual(addresses(0, size).toSorted());
  expect(await statuses(t, entryIds)).toEqual(repeated("notified", size));
});

test("deleting the Event mid-send stops the emails", async () => {
  const { t, event } = await seedWaitlist(HAND_OFF_MAX_EMAILS + 5);
  const batch = await queueFirstBatch(t, event._id);

  await send(t, batch, async (name) => {
    if (name === `Person ${HAND_OFF_MAX_EMAILS}`) {
      await t.run(
        async (ctx) => await ctx.db.patch("events", event._id, { deletingAt: Date.now() }),
      );
    }
  });

  expect(await sentTo(t)).toEqual(addresses(0, HAND_OFF_MAX_EMAILS));
});

test("two sweeps of one Waitlist at the same time email everyone once", async () => {
  const size = NOTIFICATION_BATCH_LIMIT * 3;
  const { t, event } = await seedWaitlist(size);
  const sweep = { eventId: event._id, reason: "registration-opened" as const };

  await t.mutation(internal.waitlist.queueNotificationBatch, sweep);
  await t.mutation(internal.waitlist.queueNotificationBatch, sweep);
  await finishJobs(t);

  expect((await sentTo(t)).toSorted()).toEqual(addresses(0, size).toSorted());
});

test("an entry removed or given a new email mid-send is not emailed at its old address", async () => {
  const { t, event, entryIds, identity } = await seedWaitlist(4);
  const batch = await queueFirstBatch(t, event._id);
  const admin = t.withIdentity(identity);

  await send(t, batch, async (name) => {
    if (name !== "Person 0") return;

    await admin.mutation(api.waitlist.remove, { entryId: itemAt(entryIds, 1) });
    await admin.mutation(api.waitlist.update, {
      entryId: itemAt(entryIds, 2),
      email: "moved@example.com",
    });
  });

  expect(await sentTo(t)).toEqual([address(0), address(3)]);

  await finishJobs(t);

  expect(await sentTo(t)).toEqual([address(0), address(3), "moved@example.com"]);
});

test("a suppressed address fails only its own entry", async () => {
  const { t, event, entryIds } = await seedWaitlist(3);

  await t.run(
    async (ctx) =>
      await ctx.db.insert("emailSuppressions", {
        address: address(1),
        reason: "hard_bounce",
      }),
  );

  await send(t, await queueFirstBatch(t, event._id));

  const suppressed = await t.run(
    async (ctx) => await ctx.db.get("waitlistEntries", itemAt(entryIds, 1)),
  );

  expect(await sentTo(t)).toEqual([address(0), address(2)]);
  expect(await statuses(t, entryIds)).toEqual(["notified", "failed", "notified"]);
  expect(suppressed?.notificationFailure).toEqual({ reason: "email-suppressed-bounce" });
});

test("an email that does not render fails only its own entry", async () => {
  const { t, event, entryIds } = await seedWaitlist(HAND_OFF_MAX_EMAILS + 1);
  const batch = await queueFirstBatch(t, event._id);
  const logs = captureLogLines();

  await send(t, batch, (name) =>
    name === "Person 1" ? Promise.reject(new Error("Bad template")) : Promise.resolve(),
  );

  expect(await sentTo(t)).toEqual([address(0), ...addresses(2, HAND_OFF_MAX_EMAILS + 1)]);
  expect(await statuses(t, entryIds)).toEqual([
    "notified",
    "failed",
    ...repeated("notified", HAND_OFF_MAX_EMAILS - 1),
  ]);
  expect(logs()).toContainEqual(
    expect.objectContaining({
      level: "error",
      message: "Waitlist open email could not be rendered",
      entryId: itemAt(entryIds, 1),
    }),
  );
});

test("an email the transport breaks on fails only its own entry", async () => {
  const { t, event, entryIds } = await seedWaitlist(3);
  const batch = await queueFirstBatch(t, event._id);
  const logs = captureLogLines();

  vi.stubEnv("RESEND_API_KEY", "re_test");

  const transport = vi
    .spyOn(Resend.prototype, "sendEmail")
    .mockResolvedValueOnce(emailId("email_0"))
    .mockRejectedValueOnce(new Error("Component failure"))
    .mockResolvedValueOnce(emailId("email_2"));

  await send(t, batch);

  expect(transport).toHaveBeenCalledTimes(3);
  expect(await statuses(t, entryIds)).toEqual(["notified", "failed", "notified"]);
  expect((await readEntry(t, itemAt(entryIds, 1)))?.notificationFailure).toEqual({
    reason: "email-not-queued",
  });
  expect(logs()).toContainEqual(
    expect.objectContaining({
      message: "Waitlist open email could not be queued",
      entryId: itemAt(entryIds, 1),
    }),
  );
});

test("a batch whose action crashed is resumed, and the sweep goes on without skipping or repeating anyone", async () => {
  const size = NOTIFICATION_BATCH_LIMIT + 4;
  const { t, event, entryIds } = await seedWaitlist(size);
  const batch = await queueFirstBatch(t, event._id);

  await t.mutation(internal.waitlist.queueWaitlistOpenEmails, handOff(batch, 2));

  expect(await statuses(t, entryIds)).toEqual([
    ...repeated("notified", 2),
    ...repeated("queued", NOTIFICATION_BATCH_LIMIT - 2),
    ...repeated("idle", 4),
  ]);

  await resume(t, batch);
  await finishJobs(t);

  expect(await sentTo(t)).toEqual(addresses(0, size));
  expect(await statuses(t, entryIds)).toEqual(repeated("notified", size));
});

test("a batch that keeps crashing marks its entries failed and lets the rest of the Waitlist through", async () => {
  const { t, event, entryIds } = await seedWaitlist(NOTIFICATION_BATCH_LIMIT + 1);
  const logs = captureLogLines();
  const first = await queueFirstBatch(t, event._id);

  await resume(t, first);

  const second = await scheduledSend(t);

  await resume(t, second);

  const third = await scheduledSend(t);

  expect([first.attempt, second.attempt, third.attempt]).toEqual([1, 2, 3]);

  await resume(t, third);
  await send(t, third);

  expect(await sentTo(t)).toEqual([]);
  expect(await statuses(t, entryIds)).toEqual([
    ...repeated("failed", NOTIFICATION_BATCH_LIMIT),
    "idle",
  ]);
  expect(await pendingJobs(t, "queueNotificationBatch")).toBe(1);
  expect(logs()).toContainEqual(
    expect.objectContaining({ level: "error", emailsNotSent: NOTIFICATION_BATCH_LIMIT }),
  );
});

test("a crashed batch whose Event has closed is released, not tried again or marked failed", async () => {
  const { t, event, entryIds } = await seedWaitlist(3);
  const batch = await queueFirstBatch(t, event._id);

  await t.run(async (ctx) => await ctx.db.patch("events", event._id, { status: "closed" }));
  await resume(t, { ...batch, attempt: 3 });

  expect(await statuses(t, entryIds)).toEqual(repeated("idle", 3));
  expect(await pendingJobs(t, "sendWaitlistOpenBatch")).toBe(0);
});

test("a hand-off from a batch whose entries were released and queued again sends nothing", async () => {
  const { t, event, entryIds } = await seedWaitlist(2);
  const batch = await queueFirstBatch(t, event._id);

  await t.run(
    async (ctx) =>
      await ctx.db.patch("waitlistEntries", itemAt(entryIds, 0), {
        notificationQueuedAt: batch.notificationQueuedAt + 1,
      }),
  );
  await t.mutation(internal.waitlist.queueWaitlistOpenEmails, handOff(batch, 2));

  expect(await sentTo(t)).toEqual([address(1)]);
});

test("a batch whose entry was released and queued again cannot email, fail or release it", async () => {
  const { t, event, entryIds } = await seedWaitlist(1);
  const batch = await queueFirstBatch(t, event._id);
  const entryId = itemAt(entryIds, 0);
  const queuedAgainAt = batch.notificationQueuedAt + 1;

  await t.run(
    async (ctx) =>
      await ctx.db.patch("waitlistEntries", entryId, { notificationQueuedAt: queuedAgainAt }),
  );
  await t.mutation(internal.waitlist.markNotificationsFailed, {
    entryIds: [entryId],
    notificationQueuedAt: batch.notificationQueuedAt,
    failure: { reason: "email-not-queued" },
  });
  await send(t, batch);

  const entry = await readEntry(t, entryId);

  expect(await sentTo(t)).toEqual([]);
  expect(entry).toMatchObject({ notificationQueuedAt: queuedAgainAt });
  expect(entry?.notificationFailure).toBeUndefined();
});

test("a display name cannot add a second mailbox to the To value", async () => {
  const { t, event, entryIds } = await seedWaitlist(1);

  await t.run(
    async (ctx) =>
      await ctx.db.patch("waitlistEntries", itemAt(entryIds, 0), { name: "victim@example.com," }),
  );
  await send(t, await queueFirstBatch(t, event._id));

  const emails = await t.run(async (ctx) => await ctx.db.query("devOutbox").take(5));

  expect(emails.map((email) => email.to)).toEqual([`"victim@example.com," <${address(0)}>`]);
});

test("a batch run twice emails nobody twice and continues the sweep once", async () => {
  const { t, event } = await seedWaitlist(NOTIFICATION_BATCH_LIMIT + 1);
  const batch = await queueFirstBatch(t, event._id);

  await send(t, batch);
  await send(t, batch);

  expect(await sentTo(t)).toEqual(addresses(0, NOTIFICATION_BATCH_LIMIT));
  expect(await pendingJobs(t, "queueNotificationBatch")).toBe(1);
});

test("a hand-off that races another one, or an address change, sends nothing for those entries", async () => {
  const { t, event, entryIds } = await seedWaitlist(3);
  const batch = await queueFirstBatch(t, event._id);

  await t.mutation(internal.waitlist.queueWaitlistOpenEmails, handOff(batch, 1));
  await t.run(
    async (ctx) =>
      await ctx.db.patch("waitlistEntries", itemAt(entryIds, 1), { email: "moved@example.com" }),
  );
  await t.mutation(internal.waitlist.queueWaitlistOpenEmails, handOff(batch, 3));

  expect(await sentTo(t)).toEqual([address(0), address(2)]);
});

test("a slow action that finishes after its batch was resumed does not continue the sweep too", async () => {
  const { t, event } = await seedWaitlist(NOTIFICATION_BATCH_LIMIT + 1);
  const batch = await queueFirstBatch(t, event._id);

  await send(t, batch, async (name) => {
    if (name === "Person 0") await resume(t, batch);
  });

  expect(await sentTo(t)).toEqual(addresses(0, NOTIFICATION_BATCH_LIMIT));
  expect(await pendingJobs(t, "queueNotificationBatch")).toBe(0);

  await send(t, await scheduledSend(t));

  expect(await sentTo(t)).toEqual(addresses(0, NOTIFICATION_BATCH_LIMIT));
  expect(await pendingJobs(t, "queueNotificationBatch")).toBe(1);
});

test("a batch without email delivery marks its entries failed and logs once", async () => {
  vi.stubEnv("CONVEX_CLOUD_URL", "https://example.convex.cloud");

  const { t, event, entryIds } = await seedWaitlist(3);
  const batch = await queueFirstBatch(t, event._id);
  const logs = captureLogLines();

  await send(t, batch);

  const entry = await t.run(
    async (ctx) => await ctx.db.get("waitlistEntries", itemAt(entryIds, 0)),
  );

  expect(await statuses(t, entryIds)).toEqual(repeated("failed", 3));
  expect(entry?.notificationFailure).toEqual({ reason: "email-not-configured" });
  expect(logs()).toEqual([
    expect.objectContaining({
      level: "error",
      message: expect.stringContaining("Set RESEND_API_KEY"),
      emailsNotSent: 3,
    }),
  ]);
});

test("a hand-off without email delivery records it on the entry instead of throwing", async () => {
  vi.stubEnv("CONVEX_CLOUD_URL", "https://example.convex.cloud");

  const { t, event, entryIds } = await seedWaitlist(1);
  const batch = await queueFirstBatch(t, event._id);
  const entryId = itemAt(entryIds, 0);
  const logs = captureLogLines();

  await t.mutation(internal.waitlist.queueWaitlistOpenEmails, handOff(batch, 1));

  const entry = await readEntry(t, entryId);

  expect(logs()).toContainEqual(
    expect.objectContaining({
      message: "Waitlist open email could not be queued",
      entryId,
      operation: "prepareEmail",
      reason: "TransportNotConfigured",
    }),
  );
  expect(entry?.notificationFailure).toEqual({ reason: "email-not-configured" });
  expect(entry?.notificationQueuedAt).toBeUndefined();
});
