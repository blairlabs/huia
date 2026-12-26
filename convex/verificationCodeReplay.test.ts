/// <reference types="vite/client" />
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { api, internal } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { readRegistrationCounts } from "@/convex/lib/registrationCounts";
import { retryWriteConflicts } from "@/convex/lib/writeConflicts";
import schema from "@/convex/schema";
import {
  insertDiscountCode,
  insertEvent,
  insertOrganization,
  insertRegistration,
  insertVerificationCode,
  nextSubmissionKey,
} from "@/convex/test/huiaFixtures.testHelper";
import { itemAt } from "@/shared/item-at-test-helper";
import {
  VERIFICATION_CODE_REJECTION_MESSAGES,
  VERIFICATION_CODE_TTL_MS,
} from "@/shared/verification-code";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

const EMAIL = "ana@example.com";

beforeEach(() => {
  vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  vi.stubEnv("RESEND_API_KEY", "");
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-28T09:00:00.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

async function setUp(eventArgs: Omit<Parameters<typeof insertEvent>[1], "orgId"> = {}) {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);

  const event = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);

    return await insertEvent(ctx, {
      orgId: organization._id,
      allowMultipleRegistrationsPerEmail: false,
      ...eventArgs,
    });
  });

  const code = await insertVerificationCode(t, { eventSlug: event.slug, email: EMAIL });

  return { t, event, code };
}

test("a replayed waitlist join returns the same entry without a second write", async () => {
  const { t, event, code } = await setUp({ status: "waitlist" });
  const join = { eventSlug: event.slug, name: "Ana", email: EMAIL, ...code };

  const first = await t.action(api.waitlist.join, join);
  expect(first).toMatchObject({ kind: "joined", alreadyJoined: false });

  await expect(t.action(api.waitlist.join, join)).resolves.toEqual(first);
  expect(await t.run(async (ctx) => (await ctx.db.query("waitlistEntries").take(5)).length)).toBe(
    1,
  );
});

test("a replayed paid checkout returns the same checkout without a second one", async () => {
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_fixture");
  const { t, event, code } = await setUp({ ticketPriceCents: 2_500 });

  const args = paidCheckoutArgs(event.slug, code);

  const first = await t.mutation(internal.checkouts.lifecycle.prepare, args);
  expect(first).toMatchObject({ kind: "paid" });

  await expect(t.mutation(internal.checkouts.lifecycle.prepare, args)).resolves.toMatchObject({
    kind: "paid",
    checkoutId: "checkoutId" in first ? first.checkoutId : null,
  });
  expect(await t.run(async (ctx) => (await ctx.db.query("checkoutSessions").take(5)).length)).toBe(
    1,
  );
});

function paidCheckoutArgs(
  eventSlug: string,
  code: { verificationCode: string; verificationRequest: string },
) {
  return {
    eventSlug,
    attendeeName: "Ana Ngata",
    attendeeEmail: EMAIL,
    answers: {},
    submissionKey: nextSubmissionKey(),
    allowlistRevision: null,
    ...code,
  };
}

/**
 * Submit through `retryWriteConflicts` when the first attempt commits and is then reported as a write conflict.
 * Convex only reports a conflict for a mutation it did not commit, so this is the worst case a retry could face.
 */
async function submitCommittedThenConflicting<T>(submit: () => Promise<T>) {
  const outcomes: T[] = [];

  vi.useFakeTimers({ now: Date.now(), shouldAdvanceTime: true });

  const answer = await retryWriteConflicts(async () => {
    outcomes.push(await submit());

    if (outcomes.length === 1) {
      throw new Error("Data changed while this mutation was being run");
    }

    return itemAt(outcomes, 1);
  });

  return { answer, committed: itemAt(outcomes, 0) };
}

async function storedSubmissions(t: Awaited<ReturnType<typeof setUp>>["t"], eventId: Id<"events">) {
  return await t.run(async (ctx) => ({
    registrations: (await ctx.db.query("registrations").take(5)).length,
    checkouts: (await ctx.db.query("checkoutSessions").take(5)).length,
    waitlistEntries: (await ctx.db.query("waitlistEntries").take(5)).length,
    counts: await readRegistrationCounts(ctx, eventId),
  }));
}

test("a write-conflict retry of a committed registration for the last seat returns that ticket, not Full or a second registration", async () => {
  const { t, event, code } = await setUp({ capacity: 1 });

  const { answer, committed } = await submitCommittedThenConflicting(
    async () =>
      await t.mutation(internal.registrations.completeRegistration, {
        eventSlug: event.slug,
        attendeeName: "Ana Ngata",
        attendeeEmail: EMAIL,
        answers: {},
        allowlistRevision: null,
        ...code,
      }),
  );

  expect(committed).toMatchObject({ kind: "registered" });
  expect(answer).toEqual(committed);
  await expect(storedSubmissions(t, event._id)).resolves.toMatchObject({
    registrations: 1,
    counts: { registeredCount: 1, heldCount: 0 },
  });
});

test("a write-conflict retry of a committed checkout for the last seat keeps one checkout and one seat hold", async () => {
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_fixture");
  const { t, event, code } = await setUp({ ticketPriceCents: 2_500, capacity: 1 });
  const args = paidCheckoutArgs(event.slug, code);

  const { answer, committed } = await submitCommittedThenConflicting(
    async () => await t.mutation(internal.checkouts.lifecycle.prepare, args),
  );

  expect(committed).toMatchObject({ kind: "paid" });
  expect(answer).toEqual(committed);
  await expect(storedSubmissions(t, event._id)).resolves.toMatchObject({
    checkouts: 1,
    counts: { registeredCount: 0, heldCount: 1 },
  });
});

test("a write-conflict retry of a committed waitlist join returns the same entry", async () => {
  const { t, event, code } = await setUp({ status: "waitlist" });

  const { answer, committed } = await submitCommittedThenConflicting(
    async () =>
      await t.mutation(internal.waitlist.completeJoin, {
        eventSlug: event.slug,
        name: "Ana",
        email: EMAIL,
        allowlistRevision: null,
        ...code,
      }),
  );

  expect(committed).toMatchObject({ kind: "joined", alreadyJoined: false });
  expect(answer).toEqual(committed);
  await expect(storedSubmissions(t, event._id)).resolves.toMatchObject({ waitlistEntries: 1 });
});

test("a replayed checkout with fields shown out of ID order returns the same checkout", async () => {
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_fixture");
  const { t, event, code } = await setUp({ ticketPriceCents: 2_500 });

  const [shownSecond, shownFirst] = await t.run(
    async (ctx) =>
      await Promise.all(
        [1, 0].map(
          async (order) =>
            await ctx.db.insert("participantFields", {
              eventId: event._id,
              key: `field-${order}`,
              label: `Field ${order}`,
              type: "text",
              required: false,
              order,
              answerCount: 0,
              optionAnswerCounts: {},
              optionsRevision: 0,
              updatedAt: Date.now(),
            }),
        ),
      ),
  );

  if (!shownSecond || !shownFirst) throw new Error("Participant Field fixtures are missing");

  const args = {
    ...paidCheckoutArgs(event.slug, code),
    answers: { [shownFirst]: "Shown first", [shownSecond]: "Shown second" },
  };

  const first = await t.mutation(internal.checkouts.lifecycle.prepare, args);
  expect(first).toMatchObject({ kind: "paid" });

  await expect(t.mutation(internal.checkouts.lifecycle.prepare, args)).resolves.toMatchObject({
    kind: "paid",
    checkoutId: "checkoutId" in first ? first.checkoutId : null,
  });
  expect(await t.run(async (ctx) => (await ctx.db.query("checkoutSessions").take(5)).length)).toBe(
    1,
  );
});

test("a replayed free checkout returns the same ticket without a second registration", async () => {
  const { t, event, code } = await setUp({ ticketPriceCents: 2_500 });
  await t.run(async (ctx) => await insertDiscountCode(ctx, { event, code: "FREE", value: 100 }));
  const args = { ...paidCheckoutArgs(event.slug, code), discountCode: "FREE" };

  const first = await t.mutation(internal.checkouts.lifecycle.prepare, args);
  expect(first).toMatchObject({ kind: "registered" });

  await expect(t.mutation(internal.checkouts.lifecycle.prepare, args)).resolves.toEqual(first);
  expect(await t.run(async (ctx) => (await ctx.db.query("registrations").take(5)).length)).toBe(1);
});

test("a checkout replay with another discount code or submission key is refused", async () => {
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_fixture");
  const { t, event, code } = await setUp({ ticketPriceCents: 2_500 });
  await t.run(async (ctx) => await insertDiscountCode(ctx, { event, code: "HALF" }));
  const args = paidCheckoutArgs(event.slug, code);

  const usedCode = {
    kind: "code-rejected",
    message: VERIFICATION_CODE_REJECTION_MESSAGES["no-code"],
  };

  await expect(t.mutation(internal.checkouts.lifecycle.prepare, args)).resolves.toMatchObject({
    kind: "paid",
  });

  await expect(
    t.mutation(internal.checkouts.lifecycle.prepare, { ...args, discountCode: "HALF" }),
  ).resolves.toEqual(usedCode);
  await expect(
    t.mutation(internal.checkouts.lifecycle.prepare, { ...args, discountCode: "UNKNOWN" }),
  ).resolves.toEqual(usedCode);
  await expect(
    t.mutation(internal.checkouts.lifecycle.prepare, {
      ...args,
      submissionKey: nextSubmissionKey(),
    }),
  ).resolves.toEqual(usedCode);

  const stored = await t.run(async (ctx) => ({
    checkouts: (await ctx.db.query("checkoutSessions").take(5)).length,
    failedAttempts: (await ctx.db.query("verificationCodes").take(5)).map(
      (row) => row.failedAttempts,
    ),
  }));

  expect(stored).toEqual({ checkouts: 1, failedAttempts: [0] });
});

test("a replayed Email my ticket returns the same resend reservation without spending another", async () => {
  const { t, event, code } = await setUp();
  await t.run(async (ctx) => await insertRegistration(ctx, { event, email: EMAIL }));
  const args = { eventSlug: event.slug, email: EMAIL, ...code };

  const first = await t.mutation(internal.registrations.reserveVerifiedTicketResend, args);
  expect(first).toMatchObject({ kind: "reserved", resend: { resendNumber: 1 } });

  await expect(
    t.mutation(internal.registrations.reserveVerifiedTicketResend, args),
  ).resolves.toEqual(first);

  const resends = await t.run(async (ctx) => await ctx.db.query("confirmationResends").take(5));
  expect(resends.map((resend) => resend.totalCount)).toEqual([1]);
});

test("a replayed Email my ticket sends with the same idempotency key", async () => {
  const { t, event, code } = await setUp();
  await t.run(async (ctx) => await insertRegistration(ctx, { event, email: EMAIL }));
  const args = { eventSlug: event.slug, email: EMAIL, ...code };

  await expect(t.action(api.registrations.resendTicketWithCode, args)).resolves.toEqual({
    kind: "sent",
  });
  await expect(t.action(api.registrations.resendTicketWithCode, args)).resolves.toEqual({
    kind: "sent",
  });
  await t.finishAllScheduledFunctions(vi.runAllTimers);

  const keys = await t.run(async (ctx) =>
    (await ctx.db.query("devOutbox").take(10))
      .map((email) => email.idempotencyKey)
      .filter((key) => key.startsWith("confirmation-resend:")),
  );

  expect(keys).toHaveLength(1);
});

test("a replay is refused once the registration's email has been changed", async () => {
  const { t, event, code } = await setUp();

  const args = {
    eventSlug: event.slug,
    attendeeName: "Ana Ngata",
    attendeeEmail: EMAIL,
    answers: {},
    ...code,
  };

  const first = await t.action(api.registrations.register, args);

  if (first.kind !== "registered") throw new Error(`Expected a registration, got ${first.kind}`);

  await t.run(
    async (ctx) =>
      await ctx.db.patch("registrations", first.registrationId, {
        attendeeEmail: "bea@example.com",
      }),
  );

  await expect(t.action(api.registrations.register, args)).resolves.toEqual({
    kind: "code-rejected",
    message: VERIFICATION_CODE_REJECTION_MESSAGES["no-code"],
  });
});

test("an Email my ticket replay is refused once the registration's email has been changed", async () => {
  const { t, event, code } = await setUp();

  const { registration } = await t.run(
    async (ctx) => await insertRegistration(ctx, { event, email: EMAIL }),
  );

  const args = { eventSlug: event.slug, email: EMAIL, ...code };

  await expect(
    t.mutation(internal.registrations.reserveVerifiedTicketResend, args),
  ).resolves.toMatchObject({ kind: "reserved" });
  await t.run(
    async (ctx) =>
      await ctx.db.patch("registrations", registration._id, { attendeeEmail: "bea@example.com" }),
  );

  await expect(
    t.mutation(internal.registrations.reserveVerifiedTicketResend, args),
  ).resolves.toEqual({
    kind: "code-rejected",
    message: VERIFICATION_CODE_REJECTION_MESSAGES["no-code"],
  });
});

test("a late allowlist refusal spends no attempt on a used code", async () => {
  const { t, event, code } = await setUp({ status: "waitlist" });
  const join = { eventSlug: event.slug, name: "Ana", email: EMAIL, ...code };
  const first = await t.action(api.waitlist.join, join);

  const [stored] = await t.run(async (ctx) => await ctx.db.query("verificationCodes").take(1));

  if (!stored) throw new Error("The verification code row is missing");

  await t.mutation(internal.verificationCodes.spendAttempt, { verificationCodeId: stored._id });

  await expect(
    t.run(async (ctx) => (await ctx.db.get("verificationCodes", stored._id))?.failedAttempts),
  ).resolves.toBe(0);
  await expect(t.action(api.waitlist.join, join)).resolves.toEqual(first);
});

test("a used code is refused for another flow, with a wrong code, or after it expires", async () => {
  const { t, event, code } = await setUp({ status: "waitlist" });
  const join = { eventSlug: event.slug, name: "Ana", email: EMAIL, ...code };

  await expect(t.action(api.waitlist.join, join)).resolves.toMatchObject({ kind: "joined" });

  await expect(
    t.action(api.waitlist.join, { ...join, verificationCode: "000000" }),
  ).resolves.toEqual({
    kind: "code-rejected",
    message: VERIFICATION_CODE_REJECTION_MESSAGES["wrong-code"],
  });

  await t.run(async (ctx) => await ctx.db.patch("events", event._id, { status: "open" }));
  await expect(
    t.action(api.registrations.register, {
      eventSlug: event.slug,
      attendeeName: "Ana Ngata",
      attendeeEmail: EMAIL,
      answers: {},
      ...code,
    }),
  ).resolves.toEqual({
    kind: "code-rejected",
    message: VERIFICATION_CODE_REJECTION_MESSAGES["no-code"],
  });

  await t.run(async (ctx) => await ctx.db.patch("events", event._id, { status: "waitlist" }));
  vi.advanceTimersByTime(VERIFICATION_CODE_TTL_MS + 1);
  await expect(t.action(api.waitlist.join, join)).resolves.toMatchObject({
    kind: "code-rejected",
  });
});
