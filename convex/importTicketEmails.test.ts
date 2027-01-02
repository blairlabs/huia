/// <reference types="vite/client" />
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import schema from "@/convex/schema";
import { convexTest } from "@/convex/test/convexTest.testHelper";
import {
  insertAdmin,
  insertEvent,
  insertOrganization,
  registerVerified,
} from "@/convex/test/huiaFixtures.testHelper";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

const BATCH = 50;

/** convex-test's clock moves on a millisecond per transaction. The next import turn is 200 ms away. */
const AT_ONCE_MS = 50;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

async function setUp() {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);

  const { event, otherEvent, user } = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);
    const admin = await insertAdmin(ctx, organization._id);

    return {
      event: await insertEvent(ctx, { orgId: organization._id }),
      otherEvent: await insertEvent(ctx, { orgId: organization._id, slug: "other-event" }),
      user: admin.user,
    };
  });

  const importPeople = async (
    prefix: string,
    count: number,
    {
      sendConfirmationEmails = true,
      eventId = event._id,
    }: { sendConfirmationEmails?: boolean; eventId?: Id<"events"> } = {},
  ) =>
    await t.withIdentity({ subject: user.subject }).mutation(api.registrations.importBatch, {
      eventId,
      sendConfirmationEmails,
      rows: Array.from({ length: count }, (_, index) => ({
        rowNumber: index + 2,
        attendeeName: `${prefix} ${index}`,
        attendeeEmail: `${prefix}-${index}@example.com`,
        answers: {},
      })),
    });

  /** How long from now each ticket email waits, soonest first. */
  const emailDelays = async () => {
    const jobs = await t.run(
      async (ctx) => await ctx.db.system.query("_scheduled_functions").take(500),
    );

    return jobs
      .filter((job) => job.name.endsWith("sendScheduledConfirmation"))
      .map((job) => job.scheduledTime - Date.now())
      .toSorted((a, b) => a - b);
  };

  return { t, event, otherEvent, importPeople, emailDelays };
}

test("imported people's ticket emails go out at most five a second, across batches", async () => {
  const { importPeople, emailDelays } = await setUp();

  await importPeople("first", BATCH);
  await importPeople("second", BATCH);

  const delays = await emailDelays();

  expect(delays).toHaveLength(BATCH * 2);

  for (const [index, delay] of delays.entries()) expect(delay).toBeCloseTo(index * 200, 3);
});

test("imports into two events at once share the five a second", async () => {
  const { otherEvent, importPeople, emailDelays } = await setUp();

  await Promise.all([
    importPeople("one", BATCH),
    importPeople("two", BATCH, { eventId: otherEvent._id }),
  ]);

  const delays = await emailDelays();

  expect(delays).toHaveLength(BATCH * 2);

  for (const [index, delay] of delays.entries()) {
    expect(Math.abs(delay - index * 200)).toBeLessThanOrEqual(AT_ONCE_MS);
  }
});

test("someone who registers during an import gets their ticket email at once", async () => {
  const { t, event, importPeople, emailDelays } = await setUp();

  await importPeople("before", BATCH);
  await importPeople("more", BATCH);

  const queued = await emailDelays();

  await registerVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Ana Ngata",
    attendeeEmail: "ana@example.com",
    answers: {},
  });

  const delays = await emailDelays();

  expect(delays).toHaveLength(queued.length + 1);
  expect(delays.filter((delay) => delay <= AT_ONCE_MS)).toHaveLength(2);
});

test("updating people who are already registered takes no turns from new people's emails", async () => {
  const { importPeople, emailDelays } = await setUp();

  await importPeople("person", BATCH, { sendConfirmationEmails: false });
  await importPeople("person", BATCH);
  await importPeople("new", 1);

  const [delay, ...others] = await emailDelays();

  expect(delay).toBeLessThanOrEqual(AT_ONCE_MS);
  expect(others).toEqual([]);
});
