/// <reference types="vite/client" />
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { createChallenge, solveChallenge } from "altcha-lib";
import { deriveKey } from "altcha-lib/algorithms/web/pbkdf2";
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { Result } from "effect";
import { z } from "zod";
import { api, internal } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { altchaSecretsFor, ALTCHA_CHALLENGE_TTL_MS } from "@/convex/lib/altcha";
import {
  limitPublicSubmission,
  PublicSubmissionRateLimitedError,
} from "@/convex/lib/publicSubmissions";
import {
  issueVerificationCode,
  VerificationCodeRateLimitedError,
} from "@/convex/lib/verificationCodes";
import { captureLogLines } from "@/convex/lib/log.testHelper";
import schema from "@/convex/schema";
import {
  insertEvent,
  insertOrganization,
  insertRegistration,
  nextSubmissionKey,
} from "@/convex/test/huiaFixtures";
import type { TestConvexApp } from "@/convex/test/huiaFixtures";
import { clientIpHeaderName } from "@/shared/auth";
import {
  VERIFICATION_CODE_MAX_FAILED_ATTEMPTS,
  VERIFICATION_CODE_REJECTION_MESSAGES,
  VERIFICATION_CODE_REQUEST_PATH,
  VERIFICATION_CODE_TTL_MS,
  verificationCodeRequestRefusedSchema,
  verificationCodeSentSchema,
} from "@/shared/verification-code";
import { personIndexFields } from "@/convex/lib/tablePages";
import { itemAt } from "@/shared/item-at-test-helper";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

const ALTCHA_TEST_SECRET = "altcha-test-secret";
const PROXY_SECRET = "proxy-secret-proxy-secret-proxy-secret";
const VISITOR = "198.51.100.10";

beforeEach(() => {
  vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  vi.stubEnv("AUTH_PROXY_SECRET", PROXY_SECRET);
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
  await t.finishAllScheduledFunctions(vi.runAllTimers);

  return await t.run(async (ctx) => await ctx.db.query("devOutbox").take(50));
}

type Verification = { verificationCode: string; verificationRequest: string };

async function sendCode(
  t: TestConvexApp,
  eventSlug: string,
  email: string,
  { requester = VISITOR, altcha }: { requester?: string | null; altcha?: string } = {},
) {
  const headers = new Headers({ "content-type": "application/json" });

  headers.set(clientIpHeaderName(PROXY_SECRET), requester ?? "");

  const response = await t.fetch(VERIFICATION_CODE_REQUEST_PATH, {
    method: "POST",
    headers,
    body: JSON.stringify({ eventSlug, email, altcha: altcha ?? (await solvedAltcha()) }),
  });

  const body: unknown = await response.json();

  if (!response.ok) throw new Error(verificationCodeRequestRefusedSchema.parse(body).message);

  return verificationCodeSentSchema.parse(body);
}

async function requestCode(
  t: TestConvexApp,
  eventSlug: string,
  email: string,
  options: { requester?: string | null } = {},
): Promise<Verification> {
  const sent = await sendCode(t, eventSlug, email, options);
  const emailed = (await outbox(t)).findLast((message) => message.to === sent.email);
  const verificationCode = emailed?.subject.match(/^\d{6}/u)?.[0];

  if (!verificationCode) throw new Error(`No Verification code was emailed to ${email}`);

  return { verificationCode, verificationRequest: sent.verificationRequest };
}

function wrongCode({ verificationCode, verificationRequest }: Verification): Verification {
  return {
    verificationCode: verificationCode === "000000" ? "111111" : "000000",
    verificationRequest,
  };
}

function register(t: TestConvexApp, eventSlug: string, email: string, verification: Verification) {
  return t.action(api.registrations.register, {
    eventSlug,
    attendeeName: "Ana Ngata",
    attendeeEmail: email,
    answers: {},
    ...verification,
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
      async (email) => await sendCode(t, event.slug, email),
    ),
  );

  expect(responses).toEqual([
    { email: "new@example.com", verificationRequest: expect.any(String) },
    { email: "registered@example.com", verificationRequest: expect.any(String) },
    { email: "waiting@example.com", verificationRequest: expect.any(String) },
  ]);
  expect((await outbox(t)).map((message) => message.to).toSorted()).toEqual([
    "new@example.com",
    "registered@example.com",
    "waiting@example.com",
  ]);

  const codes = await t.run(async (ctx) => await ctx.db.query("verificationCodes").take(10));

  for (const stored of codes) expect(stored.codeHash).toMatch(/^[0-9a-f]{64}$/u);
});

test("register needs the correct code for that email and Event, and a replay returns the same registration", async () => {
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

  const registered = await register(t, event.slug, "ana@example.com", code);
  expect(registered).toMatchObject({ kind: "registered" });
  await expect(register(t, event.slug, "ana@example.com", code)).resolves.toEqual(registered);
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

  await expect(t.action(api.waitlist.join, { ...join, ...wrongCode(code) })).resolves.toMatchObject(
    { kind: "code-rejected" },
  );
  expect(await t.run(async (ctx) => await ctx.db.query("waitlistEntries").take(5))).toEqual([]);

  await expect(t.action(api.waitlist.join, { ...join, ...code })).resolves.toMatchObject({
    kind: "joined",
    alreadyJoined: false,
  });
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
    t.mutation(internal.checkouts.lifecycle.prepare, { ...checkout, ...wrongCode(code) }),
  ).resolves.toMatchObject({ kind: "code-rejected" });
  expect(await t.run(async (ctx) => await ctx.db.query("checkoutSessions").take(5))).toEqual([]);

  await expect(
    t.mutation(internal.checkouts.lifecycle.prepare, { ...checkout, ...code }),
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
      ...code,
    }),
  ).resolves.toEqual({ kind: "sent" });

  const sent = await outbox(t);
  expect(sent.map((message) => message.subject)).toContain("You're registered for Test Event");

  await expect(register(t, event.slug, "ana@example.com", code)).resolves.toEqual({
    kind: "code-rejected",
    message: VERIFICATION_CODE_REJECTION_MESSAGES["no-code"],
  });
});

test("resendTicketWithCode reports a clear ConvexError when email delivery is unconfigured", async () => {
  const { t, event } = await setUp();
  await t.run(async (ctx) => await insertRegistration(ctx, { event, email: "ana@example.com" }));
  const code = await requestCode(t, event.slug, "ana@example.com");

  vi.stubEnv("CONVEX_CLOUD_URL", "https://example.convex.cloud");
  vi.stubEnv("RESEND_API_KEY", "");

  const logs = captureLogLines();

  await expect(
    t.action(api.registrations.resendTicketWithCode, {
      eventSlug: event.slug,
      email: "ana@example.com",
      ...code,
    }),
  ).rejects.toThrow("Email delivery is not configured");
  expect(logs()).toEqual([
    expect.objectContaining({ level: "error", operation: "sendConfirmationEmail" }),
  ]);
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
      ...code,
    }),
  ).resolves.toMatchObject({ kind: "joined" });
});

test("code emails keep to the per-email cooldown and daily cap for each requester, and a refusal is not logged", async () => {
  const { t, event } = await setUp();
  const warned = vi.spyOn(console, "warn").mockImplementation(() => {});

  await requestCode(t, event.slug, "ana@example.com");
  await expect(requestCode(t, event.slug, "ana@example.com")).rejects.toThrow(
    /^Wait \d+ seconds before requesting another code$/u,
  );

  for (let sent = 1; sent < 5; sent += 1) {
    vi.advanceTimersByTime(60_000);
    await requestCode(t, event.slug, "ana@example.com");
  }

  vi.advanceTimersByTime(60_000);
  await expect(requestCode(t, event.slug, "ana@example.com")).rejects.toThrow(
    "Too many codes were sent to this email today",
  );
  expect(await outbox(t)).toHaveLength(5);
  expect(warned).not.toHaveBeenCalled();
});

test("one email gets at most 20 codes a day, however many requesters ask", async () => {
  const { t, event } = await setUp();

  for (let requester = 0; requester < 4; requester += 1) {
    for (let sent = 0; sent < 5; sent += 1) {
      vi.advanceTimersByTime(60_000);
      await requestCode(t, event.slug, "ana@example.com", { requester: `203.0.113.${requester}` });
    }
  }

  await expect(
    requestCode(t, event.slug, "ana@example.com", { requester: "203.0.113.99" }),
  ).rejects.toThrow("Too many codes were sent to this email today");
  expect(await outbox(t)).toHaveLength(20);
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
      requester: email,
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

  await expect(issue(itemAt(events, 4).slug, "over-cap@example.com")).rejects.toThrow(
    "Too many codes are being sent right now",
  );
});

test("no code is sent without a valid, unused and unexpired spam check", async () => {
  const { t, event } = await setUp();

  function send(email: string, altcha: string) {
    return sendCode(t, event.slug, email, { altcha });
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

test("a suppressed address answers exactly like any other address and gets no email", async () => {
  const { t, event } = await setUp();
  await t.run(async (ctx) => {
    await ctx.db.insert("emailSuppressions", {
      address: "gone@example.com",
      reason: "hard_bounce",
    });
  });

  for (const email of ["Gone@Example.com", "fine@example.com"]) {
    await expect(sendCode(t, event.slug, email, { altcha: "unsolved" })).rejects.toThrow(
      "The spam check failed",
    );
  }

  const suppressed = await sendCode(t, event.slug, "Gone@Example.com");
  const delivered = await sendCode(t, event.slug, "fine@example.com");

  const queued = await t.run(
    async (ctx) => await ctx.db.system.query("_scheduled_functions").take(10),
  );

  const deliveries = queued
    .filter((job) => job.name.includes("verificationCodeEmail:deliver"))
    .map((job) => z.object({ email: z.string(), code: z.string() }).parse(job.args[0]));

  expect(deliveries.map((delivery) => delivery.email)).toEqual([
    "gone@example.com",
    "fine@example.com",
  ]);

  const guesses = deliveries.map(
    (delivery) =>
      wrongCode({ verificationCode: delivery.code, verificationRequest: "" }).verificationCode,
  );

  expect(suppressed).toEqual({
    email: "gone@example.com",
    verificationRequest: expect.any(String),
  });
  expect(delivered).toEqual({ email: "fine@example.com", verificationRequest: expect.any(String) });
  expect((await outbox(t)).map((message) => message.to)).toEqual(["fine@example.com"]);

  const wrongTry = {
    kind: "code-rejected",
    message: VERIFICATION_CODE_REJECTION_MESSAGES["wrong-code"],
  };

  await expect(
    register(t, event.slug, "gone@example.com", {
      verificationRequest: suppressed.verificationRequest,
      verificationCode: itemAt(guesses, 0),
    }),
  ).resolves.toEqual(wrongTry);
  await expect(
    register(t, event.slug, "fine@example.com", {
      verificationRequest: delivered.verificationRequest,
      verificationCode: itemAt(guesses, 1),
    }),
  ).resolves.toEqual(wrongTry);
});

test("another visitor cannot spend someone's code allowance or lock their code", async () => {
  const { t, event } = await setUp();
  const victim = "ana@example.com";
  const attacker = "192.0.2.66";

  const attackerCodes = [];

  for (let sent = 0; sent < 4; sent += 1) {
    vi.advanceTimersByTime(60_000);
    attackerCodes.push(await sendCode(t, event.slug, victim, { requester: attacker }));
  }

  const own = await requestCode(t, event.slug, victim);

  vi.advanceTimersByTime(60_000);
  attackerCodes.push(await sendCode(t, event.slug, victim, { requester: attacker }));

  vi.advanceTimersByTime(60_000);
  await expect(sendCode(t, event.slug, victim, { requester: attacker })).rejects.toThrow(
    "Too many codes were sent to this email today",
  );

  const guess = wrongCode(own).verificationCode;

  for (let attempt = 0; attempt < VERIFICATION_CODE_MAX_FAILED_ATTEMPTS; attempt += 1) {
    for (const verificationRequest of [
      itemAt(attackerCodes, 0).verificationRequest,
      "guessed-request",
    ]) {
      await register(t, event.slug, victim, { verificationCode: guess, verificationRequest });
    }
  }

  await expect(register(t, event.slug, victim, own)).resolves.toMatchObject({
    kind: "registered",
  });
});

const REQUESTER_BURST = 60;

const RATE_LIMIT_REFUSAL =
  /^Too many (?:submissions for this event|codes were requested from your network)/u;

function isRateLimitRefusal(error: Error): boolean {
  return RATE_LIMIT_REFUSAL.test(error.message);
}

async function eventSlugs(t: TestConvexApp, orgId: Id<"organizations">, count: number) {
  return await t.run(
    async (ctx) =>
      await Promise.all(
        Array.from(
          { length: count },
          async (_, index) => (await insertEvent(ctx, { orgId, slug: `budget-${index}` })).slug,
        ),
      ),
  );
}

test("one requester cannot spend the deployment's code budget", async () => {
  const { t, event } = await setUp();
  const slugs = await eventSlugs(t, event.orgId, 2);
  const flooder = "192.0.2.77";

  for (let index = 0; index < REQUESTER_BURST; index += 1) {
    await sendCode(t, itemAt(slugs, index % 2), `target${index}@example.com`, {
      requester: flooder,
    });
  }

  await expect(
    sendCode(t, event.slug, "one-more@example.com", { requester: flooder }),
  ).rejects.toThrow("Too many codes were requested from your network");

  await expect(sendCode(t, event.slug, "bystander@example.com")).resolves.toMatchObject({
    email: "bystander@example.com",
  });
});

test("a flooding requester holds an Event's codes back for at most two minutes", async () => {
  const { t, event } = await setUp();
  const flooder = "192.0.2.88";
  let sent = 0;

  async function floodUntilRefused() {
    for (;;) {
      try {
        await sendCode(t, event.slug, `flood${sent}@example.com`, { requester: flooder });
        sent += 1;
      } catch (cause) {
        if (cause instanceof Error && isRateLimitRefusal(cause)) return;

        throw cause;
      }
    }
  }

  async function neighbourGetsCode() {
    try {
      await sendCode(t, event.slug, `neighbour${sent}@example.com`, {
        requester: "198.51.100.20",
      });

      return true;
    } catch (cause) {
      if (cause instanceof Error && isRateLimitRefusal(cause)) return false;

      throw cause;
    }
  }

  await floodUntilRefused();
  expect(await neighbourGetsCode()).toBe(false);

  const minutesUntilServed = [];

  for (let minute = 1; minute <= 3; minute += 1) {
    vi.advanceTimersByTime(60_000);
    await floodUntilRefused();
    minutesUntilServed.push(await neighbourGetsCode());
  }

  expect(minutesUntilServed).toEqual([false, true, true]);
});

test("after its burst, a requester gets three more codes a minute", async () => {
  const { t, event } = await setUp();
  const slugs = await eventSlugs(t, event.orgId, 2);
  const steady = "192.0.2.99";
  let sent = 0;

  async function sendUntilRefused() {
    for (;;) {
      try {
        await sendCode(t, itemAt(slugs, sent % 2), `steady${sent}@example.com`, {
          requester: steady,
        });
        sent += 1;
      } catch (cause) {
        if (cause instanceof Error && isRateLimitRefusal(cause)) return;

        throw cause;
      }
    }
  }

  await sendUntilRefused();
  expect(sent).toBe(REQUESTER_BURST);

  vi.advanceTimersByTime(10 * 60 * 1000);
  await sendUntilRefused();
  expect(sent).toBe(REQUESTER_BURST + 30);
});

test("every /64 inside one IPv6 /48 shares one requester budget", async () => {
  const { t, event } = await setUp();
  const slugs = await eventSlugs(t, event.orgId, 2);

  for (let index = 0; index < REQUESTER_BURST; index += 1) {
    await sendCode(t, itemAt(slugs, index % 2), `v6-${index}@example.com`, {
      requester: `2001:db8:5:${(index + 1).toString(16)}::1`,
    });
  }

  await expect(
    sendCode(t, event.slug, "v6-more@example.com", { requester: "2001:DB8:5:ff00::1" }),
  ).rejects.toThrow("Too many codes were requested from your network");

  await expect(
    sendCode(t, event.slug, "other-network@example.com", { requester: "2001:db8:6::1" }),
  ).resolves.toMatchObject({ email: "other-network@example.com" });
});

test("every /64 inside one IPv6 /48 shares one allowance for a recipient", async () => {
  const { t, event } = await setUp();
  const victim = "ana@example.com";

  for (let subnet = 1; subnet <= 5; subnet += 1) {
    vi.advanceTimersByTime(60_000);
    await sendCode(t, event.slug, victim, { requester: `2001:db8:7:${subnet}::1` });
  }

  vi.advanceTimersByTime(60_000);
  await expect(sendCode(t, event.slug, victim, { requester: "2001:db8:7:6::1" })).rejects.toThrow(
    "Too many codes were sent to this email today",
  );

  await expect(requestCode(t, event.slug, victim)).resolves.toMatchObject({
    verificationCode: expect.any(String),
  });
});

test("a request that skips the app's proxy is refused, even with a client-chosen IP header", async () => {
  const { t, event } = await setUp();
  const logs = captureLogLines();

  const notJson = "not json at all";

  const direct: Record<string, string>[] = [
    { "content-type": "application/json" },
    { "content-type": "application/json", "x-huia-client-ip": "10.0.0.1" },
  ];

  for (const headers of direct) {
    const response = await t.fetch(VERIFICATION_CODE_REQUEST_PATH, {
      method: "POST",
      headers,
      body: JSON.stringify({
        eventSlug: event.slug,
        email: "direct@example.com",
        altcha: await solvedAltcha(),
      }),
    });

    expect(response.status).toBe(403);
  }

  const unparsed = await t.fetch(VERIFICATION_CODE_REQUEST_PATH, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: notJson,
  });

  expect(unparsed.status).toBe(403);
  expect(logs()).toEqual([]);
  expect(await outbox(t)).toEqual([]);
  await expect(sendCode(t, event.slug, "proxied@example.com")).resolves.toMatchObject({
    email: "proxied@example.com",
  });
});

test("proxied requests without a usable client IP share one budget", async () => {
  const { t, event } = await setUp();
  const slugs = await eventSlugs(t, event.orgId, 2);

  for (let index = 0; index < REQUESTER_BURST; index += 1) {
    await sendCode(t, itemAt(slugs, index % 2), `unknown${index}@example.com`, {
      requester: index % 2 === 0 ? null : "not-an-ip",
    });
  }

  await expect(
    sendCode(t, event.slug, "unknown-more@example.com", { requester: null }),
  ).rejects.toThrow("Too many codes were requested from your network");
});

test("a code request refused because email is not configured is logged once, without the address", async () => {
  const { t, event } = await setUp();
  const logs = captureLogLines();

  vi.stubEnv("CONVEX_CLOUD_URL", "https://example.convex.cloud");

  await expect(sendCode(t, event.slug, "ana@example.com")).rejects.toThrow(
    "Email delivery is not configured",
  );
  expect(logs()).toEqual([
    { level: "error", message: expect.stringContaining("Set RESEND_API_KEY") },
  ]);
  expect(JSON.stringify(logs())).not.toContain("ana@example.com");
});

test("a code for a suppressed address gets the usual answer, sends nothing and is logged without the address", async () => {
  const { t, event } = await setUp();

  await t.run(async (ctx) => {
    await ctx.db.insert("emailSuppressions", { address: "ana@example.com", reason: "hard_bounce" });
  });

  const logs = captureLogLines();

  await expect(sendCode(t, event.slug, "ana@example.com")).resolves.toEqual({
    email: "ana@example.com",
    verificationRequest: expect.any(String),
  });
  expect(await outbox(t)).toEqual([]);

  const codes = await t.run(async (ctx) => await ctx.db.query("verificationCodes").take(5));

  expect(logs()).toEqual([
    {
      level: "info",
      message: expect.stringContaining("Verification code email was not sent"),
      verificationCodeId: itemAt(codes, 0)._id,
      reason: "hard_bounce",
    },
  ]);
  expect(JSON.stringify(logs())).not.toContain("ana@example.com");
});

test("a malformed email gets a 400 refusal, not a server error", async () => {
  const { t, event } = await setUp();
  const headers = new Headers({ "content-type": "application/json" });

  headers.set(clientIpHeaderName(PROXY_SECRET), VISITOR);

  const response = await t.fetch(VERIFICATION_CODE_REQUEST_PATH, {
    method: "POST",
    headers,
    body: JSON.stringify({
      eventSlug: event.slug,
      email: "not-an-email",
      altcha: await solvedAltcha(),
    }),
  });

  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ message: "A valid email is required" });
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

  const logs = captureLogLines();

  await t.mutation(internal.verificationCodes.sweepExpired, {});
  expect(await tables()).toEqual({ codes: 1, challenges: 1 });
  expect(logs()).toEqual([]);

  vi.advanceTimersByTime(VERIFICATION_CODE_TTL_MS + 1);
  await t.mutation(internal.verificationCodes.sweepExpired, {});
  expect(await tables()).toEqual({ codes: 0, challenges: 0 });
  expect(logs()).toEqual([
    expect.objectContaining({ level: "info", codesDeleted: 1, challengesDeleted: 1 }),
  ]);
});

function rateLimitFailure(
  result: Result.Result<
    unknown,
    PublicSubmissionRateLimitedError | VerificationCodeRateLimitedError
  >,
) {
  return Result.match(result, {
    onSuccess: () => null,
    onFailure: (error) => ({
      isTypedError:
        error instanceof PublicSubmissionRateLimitedError ||
        error instanceof VerificationCodeRateLimitedError,
      operation: error.operation,
      reason: error.reason,
      eventId: error.eventId,
      retryAfterMs: error.retryAfterMs,
      message: error.message,
    }),
  });
}

test("an exhausted Event submission limit returns PublicSubmissionRateLimitedError", async () => {
  const { t, event } = await setUp();

  const outcomes = await t.run(async (ctx) => {
    const results = [];

    for (let index = 0; index < 41; index += 1) {
      results.push(rateLimitFailure(await limitPublicSubmission(ctx, event._id)));
    }

    return results;
  });

  expect(outcomes.slice(0, 40)).toEqual(Array.from({ length: 40 }, () => null));
  expect(outcomes[40]).toEqual({
    isTypedError: true,
    operation: "limitPublicSubmission",
    reason: "EventSubmissionsExhausted",
    eventId: event._id,
    retryAfterMs: expect.any(Number),
    message: expect.stringMatching(
      /^The public submission was refused because the Event submission rate limit is exhausted \(retry after \d+ ms\)\.$/u,
    ),
  });
  expect(outcomes[40]?.retryAfterMs).toBeGreaterThan(0);
});

test("a second code within the cooldown returns VerificationCodeRateLimitedError without a code", async () => {
  const { t, event } = await setUp();
  const target = { eventId: event._id, email: "ana@example.com", requester: VISITOR };

  const outcome = await t.run(async (ctx) => {
    const first = await issueVerificationCode(ctx, target);
    const second = await issueVerificationCode(ctx, target);

    return {
      firstIssued: Result.isSuccess(first),
      second: rateLimitFailure(second),
      codes: (await ctx.db.query("verificationCodes").take(5)).length,
    };
  });

  expect(outcome).toEqual({
    firstIssued: true,
    second: {
      isTypedError: true,
      operation: "issueVerificationCode",
      reason: "EmailCooldown",
      eventId: event._id,
      retryAfterMs: expect.any(Number),
      message: expect.stringMatching(
        /^The Verification code was not issued because the EmailCooldown rate limit is exhausted \(retry after \d+ ms\)\.$/u,
      ),
    },
    codes: 1,
  });
});

test("a refused code request spends no Event or requester tokens", async () => {
  const { t, event } = await setUp();

  await sendCode(t, event.slug, "ana@example.com");

  for (let attempt = 1; attempt < REQUESTER_BURST; attempt += 1) {
    await expect(sendCode(t, event.slug, "ana@example.com")).rejects.toThrow(
      /^Wait \d+ seconds? before requesting another code$/u,
    );
  }

  await expect(sendCode(t, event.slug, "ben@example.com")).resolves.toMatchObject({
    email: "ben@example.com",
  });
});

test("a rate limiter failure propagates instead of reading as an exhausted limit", async () => {
  const t = convexTest(schema, modules);

  const event = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);

    return await insertEvent(ctx, { orgId: organization._id });
  });

  await expect(
    t.run(async (ctx) => {
      await limitPublicSubmission(ctx, event._id);
    }),
  ).rejects.toThrow('Component "rateLimiter" is not registered');
});
