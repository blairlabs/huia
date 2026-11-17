/// <reference types="vite/client" />
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { createChallenge, solveChallenge } from "altcha-lib";
import { deriveKey } from "altcha-lib/algorithms/web/pbkdf2";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { api, internal } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { altchaSecretsFor, ALTCHA_CHALLENGE_TTL_MS } from "@/convex/lib/altcha";
import schema from "@/convex/schema";
import {
  insertEvent,
  insertOrganization,
  insertRegistration,
  nextSubmissionKey,
  type TestConvexApp,
} from "@/convex/test/lecternFixtures";
import {
  VERIFICATION_CODE_MAX_FAILED_ATTEMPTS,
  VERIFICATION_CODE_REJECTION_MESSAGES,
  VERIFICATION_CODE_TTL_MS,
} from "@/shared/verification-code";
import { personIndexFields } from "@/convex/lib/tablePages";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

const ALTCHA_TEST_SECRET = "altcha-test-secret";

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
    await ctx.db.insert("altchaSecrets", { hmacSecret: ALTCHA_TEST_SECRET });
    const organization = await insertOrganization(ctx);

    return await insertEvent(ctx, {
      orgId: organization._id,
      allowMultipleRegistrationsPerEmail: false,
      ...eventArgs,
    });
  });

  return { t, event };
}

async function solvedAltcha(expiresInMs = ALTCHA_CHALLENGE_TTL_MS): Promise<string> {
  const challenge = await createChallenge({
    algorithm: "PBKDF2/SHA-256",
    cost: 1,
    counter: 3,
    deriveKey,
    expiresAt: Math.floor((Date.now() + expiresInMs) / 1000),
    ...altchaSecretsFor(ALTCHA_TEST_SECRET),
  });

  const solution = await solveChallenge({ challenge, deriveKey });

  return btoa(JSON.stringify({ challenge, solution }));
}

async function outbox(t: TestConvexApp): Promise<Doc<"devOutbox">[]> {
  return await t.run(async (ctx) => await ctx.db.query("devOutbox").take(50));
}

async function requestCode(t: TestConvexApp, eventSlug: string, email: string): Promise<string> {
  await t.action(api.verificationCodeEmail.send, {
    eventSlug,
    email,
    altcha: await solvedAltcha(),
  });

  const sent = (await outbox(t)).findLast((message) => message.to === email);
  const code = sent?.subject.match(/^\d{6}/u)?.[0];

  if (!code) throw new Error(`No Verification code was emailed to ${email}`);

  return code;
}

function wrongCode(code: string): string {
  return code === "000000" ? "111111" : "000000";
}

function register(t: TestConvexApp, eventSlug: string, email: string, verificationCode: string) {
  return t.action(api.registrations.register, {
    eventSlug,
    attendeeName: "Ana Ngata",
    attendeeEmail: email,
    answers: {},
    verificationCode,
  });
}

async function registrationCount(t: TestConvexApp): Promise<number> {
  return await t.run(async (ctx) => (await ctx.db.query("registrations").take(50)).length);
}

test("a code request answers the same for a new, a registered and a waitlisted email", async () => {
  const { t, event } = await setUp();

  await t.run(async (ctx) => {
    await insertRegistration(ctx, { event, email: "registered@example.com" });
    await ctx.db.insert("waitlistEntries", {
      eventId: event._id,
      name: "Wai",
      email: "waiting@example.com",
      ...personIndexFields("Wai", "waiting@example.com"),
      updatedAt: Date.now(),
    });
  });

  const responses = await Promise.all(
    ["new@example.com", "registered@example.com", "waiting@example.com"].map(
      async (email) =>
        await t.action(api.verificationCodeEmail.send, {
          eventSlug: event.slug,
          email,
          altcha: await solvedAltcha(),
        }),
    ),
  );

  expect(responses).toEqual([
    { email: "new@example.com" },
    { email: "registered@example.com" },
    { email: "waiting@example.com" },
  ]);
  expect((await outbox(t)).map((message) => message.to).toSorted()).toEqual([
    "new@example.com",
    "registered@example.com",
    "waiting@example.com",
  ]);

  const codes = await t.run(async (ctx) => await ctx.db.query("verificationCodes").take(10));

  for (const stored of codes) expect(stored.codeHash).toMatch(/^[0-9a-f]{64}$/u);
});

test("register needs the correct code for that email and Event, and each code works once", async () => {
  const { t, event } = await setUp();

  const otherEvent = await t.run(
    async (ctx) => await insertEvent(ctx, { orgId: event.orgId, slug: "other-event" }),
  );

  const code = await requestCode(t, event.slug, "ana@example.com");
  const otherCode = await requestCode(t, otherEvent.slug, "bea@example.com");

  await expect(register(t, event.slug, "ana@example.com", wrongCode(code))).resolves.toEqual({
    kind: "code-rejected",
    message: VERIFICATION_CODE_REJECTION_MESSAGES["wrong-code"],
  });
  await expect(register(t, event.slug, "bea@example.com", otherCode)).resolves.toMatchObject({
    kind: "code-rejected",
  });
  expect(await registrationCount(t)).toBe(0);

  await expect(register(t, event.slug, "ana@example.com", code)).resolves.toMatchObject({
    kind: "registered",
  });
  await expect(register(t, event.slug, "ana@example.com", code)).resolves.toEqual({
    kind: "code-rejected",
    message: VERIFICATION_CODE_REJECTION_MESSAGES["no-code"],
  });
  expect(await registrationCount(t)).toBe(1);
});

test("a 6th try after 5 wrong ones and an expired code are both refused", async () => {
  const { t, event } = await setUp();
  const code = await requestCode(t, event.slug, "ana@example.com");

  for (let attempt = 1; attempt <= VERIFICATION_CODE_MAX_FAILED_ATTEMPTS; attempt += 1) {
    await register(t, event.slug, "ana@example.com", wrongCode(code));
  }

  await expect(register(t, event.slug, "ana@example.com", code)).resolves.toEqual({
    kind: "code-rejected",
    message: VERIFICATION_CODE_REJECTION_MESSAGES["locked-out"],
  });

  vi.advanceTimersByTime(60_000);
  const freshCode = await requestCode(t, event.slug, "ana@example.com");
  vi.advanceTimersByTime(VERIFICATION_CODE_TTL_MS + 1);

  await expect(register(t, event.slug, "ana@example.com", freshCode)).resolves.toEqual({
    kind: "code-rejected",
    message: VERIFICATION_CODE_REJECTION_MESSAGES.expired,
  });
  expect(await registrationCount(t)).toBe(0);
});

test("joining the Waitlist needs a correct code", async () => {
  const { t, event } = await setUp({ status: "waitlist" });
  const code = await requestCode(t, event.slug, "ana@example.com");
  const join = { eventSlug: event.slug, name: "Ana", email: "ana@example.com" };

  await expect(
    t.action(api.waitlist.join, { ...join, verificationCode: wrongCode(code) }),
  ).resolves.toMatchObject({ kind: "code-rejected" });
  expect(await t.run(async (ctx) => await ctx.db.query("waitlistEntries").take(5))).toEqual([]);

  await expect(
    t.action(api.waitlist.join, { ...join, verificationCode: code }),
  ).resolves.toMatchObject({ kind: "joined", alreadyJoined: false });
});

test("starting a paid Checkout needs a correct code", async () => {
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_fixture");
  const { t, event } = await setUp({ ticketPriceCents: 2_500 });
  const code = await requestCode(t, event.slug, "ana@example.com");

  const checkout = {
    eventSlug: event.slug,
    attendeeName: "Ana Ngata",
    attendeeEmail: "ana@example.com",
    answers: {},
    submissionKey: nextSubmissionKey(),
    allowlistRevision: null,
  };

  await expect(
    t.mutation(internal.checkouts.lifecycle.prepare, {
      ...checkout,
      verificationCode: wrongCode(code),
    }),
  ).resolves.toMatchObject({ kind: "code-rejected" });
  expect(await t.run(async (ctx) => await ctx.db.query("checkoutSessions").take(5))).toEqual([]);

  await expect(
    t.mutation(internal.checkouts.lifecycle.prepare, { ...checkout, verificationCode: code }),
  ).resolves.toMatchObject({ kind: "paid" });
});

test("a duplicate after a correct code offers Resend my Ticket with the same code", async () => {
  const { t, event } = await setUp();
  await t.run(async (ctx) => await insertRegistration(ctx, { event, email: "ana@example.com" }));
  const code = await requestCode(t, event.slug, "ana@example.com");

  await expect(register(t, event.slug, "ana@example.com", code)).resolves.toEqual({
    kind: "already-registered",
  });

  await expect(
    t.action(api.registrations.resendTicketWithCode, {
      eventSlug: event.slug,
      email: "ana@example.com",
      verificationCode: code,
    }),
  ).resolves.toEqual({ kind: "sent" });

  const sent = await outbox(t);
  expect(sent.map((message) => message.subject)).toContain("You're registered for Test Event");

  await expect(
    t.action(api.registrations.resendTicketWithCode, {
      eventSlug: event.slug,
      email: "ana@example.com",
      verificationCode: code,
    }),
  ).resolves.toMatchObject({ kind: "code-rejected" });
});

test("an Event that fills while a code is pending shows Full and the code joins the Waitlist", async () => {
  const { t, event } = await setUp({ capacity: 1 });
  const code = await requestCode(t, event.slug, "ana@example.com");
  const otherCode = await requestCode(t, event.slug, "bea@example.com");

  await register(t, event.slug, "bea@example.com", otherCode);

  await expect(register(t, event.slug, "ana@example.com", code)).resolves.toEqual({
    kind: "full",
  });
  await expect(
    t.action(api.waitlist.join, {
      eventSlug: event.slug,
      name: "Ana",
      email: "ana@example.com",
      verificationCode: code,
    }),
  ).resolves.toMatchObject({ kind: "joined" });
});

test("code emails keep to the per-email cooldown and daily cap", async () => {
  const { t, event } = await setUp();

  await requestCode(t, event.slug, "ana@example.com");
  await expect(requestCode(t, event.slug, "ana@example.com")).rejects.toThrow(
    "Wait 60 seconds before requesting another code",
  );

  for (let sent = 1; sent < 10; sent += 1) {
    vi.advanceTimersByTime(60_000);
    await requestCode(t, event.slug, "ana@example.com");
  }

  vi.advanceTimersByTime(60_000);
  await expect(requestCode(t, event.slug, "ana@example.com")).rejects.toThrow(
    "Too many codes were sent to this email today",
  );
  expect(await outbox(t)).toHaveLength(10);
});

test("code requests keep to the per-Event limit and the deployment-wide cap", async () => {
  const { t, event } = await setUp();

  const events = await t.run(
    async (ctx) =>
      await Promise.all(
        Array.from(
          { length: 5 },
          async (_, index) =>
            await insertEvent(ctx, { orgId: event.orgId, slug: `capped-${index}` }),
        ),
      ),
  );

  async function issue(eventSlug: string, email: string) {
    return await t.mutation(internal.verificationCodes.issue, {
      eventSlug,
      email,
      altcha: await solvedAltcha(),
    });
  }

  for (let index = 0; index < 40; index += 1) {
    await issue(event.slug, `person${index}@example.com`);
  }

  await expect(issue(event.slug, "one-more@example.com")).rejects.toThrow(
    "Too many submissions for this event",
  );

  for (const [eventIndex, capped] of events.entries()) {
    const count = eventIndex < 4 ? 40 : 0;

    for (let index = 0; index < count; index += 1) {
      await issue(capped.slug, `event${eventIndex}-person${index}@example.com`);
    }
  }

  await expect(issue(events[4].slug, "over-cap@example.com")).rejects.toThrow(
    "Too many codes are being sent right now",
  );
});

test("no code is sent without a valid, unused and unexpired spam check", async () => {
  const { t, event } = await setUp();

  function send(email: string, altcha: string) {
    return t.action(api.verificationCodeEmail.send, { eventSlug: event.slug, email, altcha });
  }

  await expect(send("garbage@example.com", "not-a-payload")).rejects.toThrow(
    "The spam check failed",
  );

  const forged = JSON.parse(atob(await solvedAltcha()));
  forged.challenge.parameters.cost = 2;
  await expect(send("forged@example.com", btoa(JSON.stringify(forged)))).rejects.toThrow(
    "The spam check failed",
  );

  const used = await solvedAltcha();
  await send("first@example.com", used);
  await expect(send("second@example.com", used)).rejects.toThrow("The spam check failed");

  const expiring = await solvedAltcha();
  vi.advanceTimersByTime(ALTCHA_CHALLENGE_TTL_MS + 1_000);
  await expect(send("late@example.com", expiring)).rejects.toThrow("The spam check expired");

  expect((await outbox(t)).map((message) => message.to)).toEqual(["first@example.com"]);
});

test("a suppressed address gets a message and no email", async () => {
  const { t, event } = await setUp();
  await t.run(async (ctx) => {
    await ctx.db.insert("emailSuppressions", {
      address: "gone@example.com",
      reason: "hard_bounce",
    });
  });

  await expect(requestCode(t, event.slug, "Gone@Example.com")).rejects.toThrow(
    "We can't send email to this address. Use another email.",
  );
  expect(await outbox(t)).toEqual([]);
});

test("the server signs challenges with one stored key and they expire in 5 minutes", async () => {
  const t = convexTest(schema, modules);

  const first = await t.mutation(api.verificationCodes.altchaChallenge, {});
  const second = await t.mutation(api.verificationCodes.altchaChallenge, {});

  expect(first.signature).toMatch(/^[0-9a-f]+$/u);
  expect(first.parameters.expiresAt).toBe(
    Math.floor((Date.now() + ALTCHA_CHALLENGE_TTL_MS) / 1000),
  );
  expect(second.parameters.nonce).not.toBe(first.parameters.nonce);
  expect(await t.run(async (ctx) => await ctx.db.query("altchaSecrets").take(5))).toHaveLength(1);
});

test("the sweep deletes expired codes and used challenge records", async () => {
  const { t, event } = await setUp();
  await requestCode(t, event.slug, "ana@example.com");

  const tables = async () =>
    await t.run(async (ctx) => ({
      codes: (await ctx.db.query("verificationCodes").take(5)).length,
      challenges: (await ctx.db.query("usedAltchaChallenges").take(5)).length,
    }));

  await t.mutation(internal.verificationCodes.sweepExpired, {});
  expect(await tables()).toEqual({ codes: 1, challenges: 1 });

  vi.advanceTimersByTime(VERIFICATION_CODE_TTL_MS + 1);
  await t.mutation(internal.verificationCodes.sweepExpired, {});
  expect(await tables()).toEqual({ codes: 0, challenges: 0 });
});
