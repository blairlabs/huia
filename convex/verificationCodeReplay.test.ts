/// <reference types="vite/client" />
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { api, internal } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { readRegistrationCounts } from "@/convex/lib/registrationCounts";
import schema from "@/convex/schema";
import {
  insertDiscountCode,
  insertEvent,
  insertOrganization,
  insertRegistration,
  insertVerificationCode,
  nextSubmissionKey,
} from "@/convex/test/huiaFixtures.testHelper";
import { SESSION_ATTACH_LEASE_MS } from "@/shared/limits";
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

test("a replayed paid checkout for the last seat returns the same checkout without a second one", async () => {
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_fixture");
  const { t, event, code } = await setUp({ ticketPriceCents: 2_500, capacity: 1 });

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
  expect(await seatCounts(t, event._id)).toMatchObject({ registeredCount: 0, heldCount: 1 });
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

async function seatCounts(t: Awaited<ReturnType<typeof setUp>>["t"], eventId: Id<"events">) {
  return await t.run(async (ctx) => await readRegistrationCounts(ctx, eventId));
}

test("a replayed registration for the last seat returns that ticket, not Full or a second registration", async () => {
  const { t, event, code } = await setUp({ capacity: 1 });

  const args = {
    eventSlug: event.slug,
    attendeeName: "Ana Ngata",
    attendeeEmail: EMAIL,
    answers: {},
    ...code,
  };

  const first = await t.action(api.registrations.register, args);
  expect(first).toMatchObject({ kind: "registered" });

  await expect(t.action(api.registrations.register, args)).resolves.toEqual(first);
  expect(await seatCounts(t, event._id)).toMatchObject({ registeredCount: 1, heldCount: 0 });
  expect(await t.run(async (ctx) => (await ctx.db.query("registrations").take(5)).length)).toBe(1);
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

test("a used code replayed after a newer tab replaced its checkout is refused and leaves that tab open", async () => {
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_fixture");
  const { t, event, code } = await setUp({ ticketPriceCents: 2_500 });
  const first = paidCheckoutArgs(event.slug, code);

  await expect(t.mutation(internal.checkouts.lifecycle.prepare, first)).resolves.toMatchObject({
    kind: "paid",
  });

  vi.advanceTimersByTime(SESSION_ATTACH_LEASE_MS + 1_000);

  const newerCode = await insertVerificationCode(t, { eventSlug: event.slug, email: EMAIL });

  const newer = await t.mutation(
    internal.checkouts.lifecycle.prepare,
    paidCheckoutArgs(event.slug, newerCode),
  );

  if (newer.kind !== "paid") throw new Error("Expected a paid checkout");

  await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId: newer.checkoutId,
    stripeSessionId: "cs_newer_tab",
  });

  await expect(
    t.mutation(internal.checkouts.lifecycle.prepare, {
      ...first,
      closedSessionIds: ["cs_newer_tab"],
    }),
  ).resolves.toEqual({
    kind: "code-rejected",
    message: VERIFICATION_CODE_REJECTION_MESSAGES["no-code"],
  });

  const stored = await t.run(async (ctx) => await ctx.db.query("checkoutSessions").take(5));
  expect(stored.map(({ _id, status }) => ({ _id, status }))).toContainEqual({
    _id: newer.checkoutId,
    status: "pending",
  });
  expect(stored).toHaveLength(2);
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
