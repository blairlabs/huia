/// <reference types="vite/client" />
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { captureLogLines } from "@/convex/lib/log.testHelper";
import schema from "@/convex/schema";
import {
  insertAdmin,
  insertEvent,
  insertOrganization,
  insertRegistration,
  insertVerificationCode,
  nextSubmissionKey,
} from "@/convex/test/huiaFixtures.testHelper";
import type { TestConvexApp } from "@/convex/test/huiaFixtures.testHelper";
import { VERIFICATION_CODE_MAX_FAILED_ATTEMPTS } from "@/shared/verification-code";
import { ALLOWLIST_TIMEOUT_MS, DEFAULT_ALLOWLIST_REFUSAL_MESSAGE } from "@/shared/allowlist";
import { personIndexFields } from "@/convex/lib/tablePages";
import { shouldNeverHappen } from "@/shared/defects";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

const ENDPOINT = "https://club.example.com/api/huia-allowlist";

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  vi.stubEnv("RESEND_API_KEY", "");
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function respondWith(status: number, body: string) {
  fetchMock.mockImplementation(() => Promise.resolve(new Response(body, { status })));
}

const DISCORD_URL = `https://discord.com/api/webhooks/123456789012345678/${"a".repeat(68)}`;

function requestUrl(input: RequestInfo | URL): string {
  return input instanceof Request ? input.url : input.toString();
}

function respondFromEndpoint(status: number, body: string) {
  fetchMock.mockImplementation((input) =>
    Promise.resolve(
      requestUrl(input) === ENDPOINT
        ? new Response(body, { status })
        : new Response(null, { status: 204 }),
    ),
  );
}

async function notifyOnCheckFailure(
  t: TestConvexApp,
  asAdmin: ReturnType<TestConvexApp["withIdentity"]>,
) {
  registerRateLimiter(t);
  await asAdmin.mutation(api.notifications.manage.create, {
    channel: "discord",
    webhookUrl: DISCORD_URL,
    enabledEvents: ["allowlist.check_failed"],
  });
}

async function discordPosts(t: TestConvexApp): Promise<string[]> {
  await t.finishAllScheduledFunctions(() => {});

  return await Promise.all(
    fetchMock.mock.calls
      .filter(([input]) => requestUrl(input) === DISCORD_URL)
      .map(async ([, init]) => await new Response(init?.body).text()),
  );
}

function allowedResponse(allowed: boolean) {
  respondWith(200, JSON.stringify({ allowed }));
}

async function setUp(event: { allowlistOnly?: boolean; ticketPriceCents?: number } = {}) {
  const t = convexTest(schema, modules);

  const { organization, admin, ...rest } = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);

    return {
      organization: org,
      admin: await insertAdmin(ctx, org._id),
      event: await insertEvent(ctx, {
        orgId: org._id,
        allowlistOnly: event.allowlistOnly ?? true,
        allowMultipleRegistrationsPerEmail: false,
        ticketPriceCents: event.ticketPriceCents ?? 0,
      }),
    };
  });

  const asAdmin = t.withIdentity({ subject: admin.user.subject });

  return { t, asAdmin, organization, ...rest };
}

async function configure(asAdmin: ReturnType<TestConvexApp["withIdentity"]>) {
  await asAdmin.mutation(api.allowlist.update, {
    url: ENDPOINT,
    refusalMessage: "Join the club to come along.",
    refusalLinkUrl: "https://club.example.com/join",
  });

  return await asAdmin.mutation(api.allowlist.regenerateSecret, {});
}

async function register(t: TestConvexApp, event: Doc<"events">, email = "Ana@Example.com ") {
  const verification = await insertVerificationCode(t, { eventSlug: event.slug, email });

  return await t.action(api.registrations.register, {
    eventSlug: event.slug,
    attendeeName: "Ana Ngata",
    attendeeEmail: email,
    answers: {},
    ...verification,
  });
}

async function joinWaitlist(t: TestConvexApp, event: Doc<"events">, email = "ana@example.com") {
  const verification = await insertVerificationCode(t, { eventSlug: event.slug, email });

  return await t.action(api.waitlist.join, {
    eventSlug: event.slug,
    name: "Ana Ngata",
    email,
    ...verification,
  });
}

async function rows(t: TestConvexApp) {
  return await t.run(async (ctx) => ({
    registrations: await ctx.db.query("registrations").take(10),
    waitlistEntries: await ctx.db.query("waitlistEntries").take(10),
    checkouts: await ctx.db.query("checkoutSessions").take(10),
    verificationCodes: await ctx.db.query("verificationCodes").take(10),
  }));
}

test("a verified email the endpoint rejects gets the Organisation's message and no Registration", async () => {
  const { t, asAdmin, event } = await setUp();
  const secret = await configure(asAdmin);
  allowedResponse(false);

  await expect(register(t, event)).resolves.toEqual({
    kind: "not-allowlisted",
    email: "ana@example.com",
    message: "Join the club to come along.",
    linkUrl: "https://club.example.com/join",
  });

  expect(fetchMock).toHaveBeenCalledOnce();
  const [url, init] = fetchMock.mock.calls[0] ?? [];
  expect(url && requestUrl(url)).toBe(ENDPOINT);
  expect(init?.method).toBe("POST");
  expect(init?.redirect).toBe("manual");
  expect(new Headers(init?.headers).get("Authorization")).toBe(`Bearer ${secret}`);
  expect(new Headers(init?.headers).get("Content-Type")).toBe("application/json");
  await expect(new Response(init?.body).text()).resolves.toBe(
    JSON.stringify({ email: "ana@example.com" }),
  );
  expect((await rows(t)).registrations).toEqual([]);
});

test("one Verification code buys a bounded number of requests while the email is refused", async () => {
  const { t, asAdmin, event } = await setUp();
  await configure(asAdmin);
  allowedResponse(false);

  const verification = await insertVerificationCode(t, {
    eventSlug: event.slug,
    email: "ana@example.com",
  });

  const attempt = async () =>
    await t.action(api.registrations.register, {
      eventSlug: event.slug,
      attendeeName: "Ana Ngata",
      attendeeEmail: "ana@example.com",
      answers: {},
      ...verification,
    });

  const results = [];

  for (let i = 0; i < 20; i += 1) results.push(await attempt());

  expect(fetchMock.mock.calls).toHaveLength(VERIFICATION_CODE_MAX_FAILED_ATTEMPTS);
  expect(results.slice(0, VERIFICATION_CODE_MAX_FAILED_ATTEMPTS).map((r) => r.kind)).toEqual(
    Array.from({ length: VERIFICATION_CODE_MAX_FAILED_ATTEMPTS }, () => "not-allowlisted"),
  );
  expect(results.at(-1)).toMatchObject({ kind: "code-rejected" });
});

test("a failed Allowlist request does not spend the Verification code", async () => {
  const { t, asAdmin, event } = await setUp();
  await configure(asAdmin);
  fetchMock.mockImplementation(() => Promise.reject(new Error("down")));

  for (let i = 0; i < 8; i += 1) {
    await expect(register(t, event)).resolves.toEqual({ kind: "allowlist-unavailable" });
  }

  expect((await rows(t)).verificationCodes.every((code) => code.failedAttempts === 0)).toBe(true);
});

test("a rejected email gets no Waitlist Entry and no Checkout", async () => {
  const { t, asAdmin, event } = await setUp({ ticketPriceCents: 2_500 });
  await configure(asAdmin);
  await t.run(async (ctx) => await ctx.db.patch("events", event._id, { status: "waitlist" }));
  allowedResponse(false);

  await expect(joinWaitlist(t, event)).resolves.toMatchObject({ kind: "not-allowlisted" });

  await t.run(async (ctx) => await ctx.db.patch("events", event._id, { status: "open" }));

  const verification = await insertVerificationCode(t, {
    eventSlug: event.slug,
    email: "ana@example.com",
  });

  await expect(
    t.action(api.checkouts.actions.createCheckout, {
      eventSlug: event.slug,
      attendeeName: "Ana Ngata",
      attendeeEmail: "ana@example.com",
      answers: {},
      submissionKey: nextSubmissionKey(),
      ...verification,
    }),
  ).resolves.toMatchObject({ kind: "not-allowlisted" });

  const after = await rows(t);
  expect(after.waitlistEntries).toEqual([]);
  expect(after.checkouts).toEqual([]);
});

test("a verified email the endpoint accepts registers and joins the Waitlist", async () => {
  const { t, asAdmin, event } = await setUp();
  await configure(asAdmin);
  allowedResponse(true);

  await expect(register(t, event)).resolves.toMatchObject({ kind: "registered" });
  expect((await rows(t)).verificationCodes.map((code) => code.consumed?.outcome.flow)).toEqual([
    "registration",
  ]);

  await t.run(async (ctx) => await ctx.db.patch("events", event._id, { status: "waitlist" }));
  await expect(joinWaitlist(t, event, "bea@example.com")).resolves.toMatchObject({
    kind: "joined",
  });
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

test("an open Event never calls the endpoint", async () => {
  const { t, asAdmin, event } = await setUp({ allowlistOnly: false });
  await configure(asAdmin);

  await expect(register(t, event)).resolves.toMatchObject({ kind: "registered" });
  expect(fetchMock).not.toHaveBeenCalled();
});

test("a wrong Verification code never reaches the endpoint", async () => {
  const { t, asAdmin, event } = await setUp();
  await configure(asAdmin);

  const verification = await insertVerificationCode(t, {
    eventSlug: event.slug,
    email: "ana@example.com",
  });

  await expect(
    t.action(api.registrations.register, {
      eventSlug: event.slug,
      attendeeName: "Ana Ngata",
      attendeeEmail: "ana@example.com",
      answers: {},
      ...verification,
      verificationCode: "999999",
    }),
  ).resolves.toMatchObject({ kind: "code-rejected" });
  expect(fetchMock).not.toHaveBeenCalled();
});

test.each([
  { name: "a 401", respond: () => respondWith(401, ""), error: "401: unauthorised" },
  { name: "a 500", respond: () => respondWith(500, "boom"), error: "500: unexpected status" },
  {
    name: "a 401 with an error page over 64 KiB",
    respond: () => respondWith(401, " ".repeat(64 * 1024 + 1)),
    error: "401: unauthorised",
  },
  {
    name: "a non-boolean body",
    respond: () => respondWith(200, JSON.stringify({ allowed: "yes" })),
    error: '200: expected { "allowed": true | false }',
  },
  {
    name: "a non-JSON body",
    respond: () => respondWith(200, "<html>"),
    error: "200: the response wasn't JSON",
  },
  {
    name: "a body over 64 KiB",
    respond: () => respondWith(200, " ".repeat(64 * 1024 + 1)),
    error: "the response was too large",
  },
  {
    name: "a refused connection",
    respond: () => fetchMock.mockRejectedValue(new TypeError("fetch failed")),
    error: "couldn't connect",
  },
])("$name refuses with the couldn't-check result and records the error", async (scenario) => {
  const { t, asAdmin, event } = await setUp();
  await configure(asAdmin);
  scenario.respond();

  await expect(register(t, event)).resolves.toEqual({ kind: "allowlist-unavailable" });

  expect((await rows(t)).registrations).toEqual([]);
  await expect(asAdmin.query(api.allowlist.getSettings, {})).resolves.toMatchObject({
    lastError: scenario.error,
  });
});

test("a request still running after 5 seconds refuses as timed out", async () => {
  const { t, asAdmin, event } = await setUp();
  await configure(asAdmin);

  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

  const sent = Promise.withResolvers<AbortSignal>();

  fetchMock.mockImplementation(async (_input, init) => {
    const signal = init?.signal ?? shouldNeverHappen("The Allowlist request has no signal");
    sent.resolve(signal);

    return await new Promise<Response>((_resolve, reject) => {
      signal.addEventListener("abort", () =>
        reject(new DOMException("The operation was aborted.", "AbortError")),
      );
    });
  });

  const registered = register(t, event);
  const signal = await sent.promise;
  vi.advanceTimersByTime(ALLOWLIST_TIMEOUT_MS - 1);
  expect(signal.aborted).toBe(false);
  vi.advanceTimersByTime(1);
  vi.useRealTimers();

  await expect(registered).resolves.toEqual({ kind: "allowlist-unavailable" });

  expect(signal.aborted).toBe(true);
  expect(ALLOWLIST_TIMEOUT_MS).toBe(5000);
  await expect(asAdmin.query(api.allowlist.getSettings, {})).resolves.toMatchObject({
    lastError: "timed out",
  });
});

test("a defect while reading the endpoint's answer fails the action instead of reporting couldn't connect", async () => {
  const { t, asAdmin, event } = await setUp();
  await configure(asAdmin);

  const response = new Response(JSON.stringify({ allowed: true }));
  Object.defineProperty(response, "status", {
    get: () => {
      throw new Error("status getter broke");
    },
  });
  fetchMock.mockResolvedValue(response);

  await expect(register(t, event)).rejects.toThrow("status getter broke");
  await expect(asAdmin.query(api.allowlist.getSettings, {})).resolves.toMatchObject({
    lastError: null,
  });
});

test("an email already registered or waitlisted is told so without a request", async () => {
  const { t, asAdmin, event } = await setUp();
  await configure(asAdmin);
  await t.run(async (ctx) => {
    await insertRegistration(ctx, { event, email: "ana@example.com" });
    await ctx.db.insert("waitlistEntries", {
      eventId: event._id,
      name: "Bea",
      email: "bea@example.com",
      ...personIndexFields("Bea", "bea@example.com"),
      updatedAt: Date.now(),
    });
  });
  allowedResponse(false);

  await expect(register(t, event)).resolves.toEqual({ kind: "already-registered" });

  await t.run(async (ctx) => await ctx.db.patch("events", event._id, { status: "waitlist" }));
  await expect(joinWaitlist(t, event, "bea@example.com")).resolves.toMatchObject({
    kind: "joined",
    alreadyJoined: true,
  });
  expect(fetchMock).not.toHaveBeenCalled();
});

test("an approval from a secret regenerated mid-check doesn't register", async () => {
  const { t, asAdmin, event } = await setUp();
  await configure(asAdmin);

  fetchMock.mockImplementation(async () => {
    await asAdmin.mutation(api.allowlist.regenerateSecret, {});

    return new Response(JSON.stringify({ allowed: true }), { status: 200 });
  });

  await expect(register(t, event)).resolves.toEqual({ kind: "allowlist-unavailable" });
  expect((await rows(t)).registrations).toEqual([]);
});

test("saving the same URL keeps a check in flight valid", async () => {
  const { t, asAdmin, event } = await setUp();
  await configure(asAdmin);

  fetchMock.mockImplementation(async () => {
    await asAdmin.mutation(api.allowlist.update, { url: ENDPOINT });

    return new Response(JSON.stringify({ allowed: true }), { status: 200 });
  });

  await expect(register(t, event)).resolves.toMatchObject({ kind: "registered" });
});

test("the same error isn't rewritten within a minute", async () => {
  const { t, asAdmin, event } = await setUp();
  await configure(asAdmin);
  respondWith(500, "");

  await register(t, event);
  const first = await asAdmin.query(api.allowlist.getSettings, {});
  await register(t, event, "bea@example.com");

  await expect(asAdmin.query(api.allowlist.getSettings, {})).resolves.toMatchObject({
    lastErrorAt: first.lastErrorAt,
  });
});

test("a failed check notifies once an hour without the email", async () => {
  const { t, asAdmin, event, organization } = await setUp();
  await configure(asAdmin);
  await notifyOnCheckFailure(t, asAdmin);
  respondFromEndpoint(500, "");

  const logs = captureLogLines();

  await register(t, event);
  const posts = await discordPosts(t);

  expect(logs()).toEqual([
    {
      level: "error",
      message: expect.stringContaining("allowlist could not be checked"),
      orgId: organization._id,
      reason: "500: unexpected status",
    },
  ]);
  expect(posts).toHaveLength(1);
  expect(JSON.parse(posts[0] ?? "").embeds[0]).toMatchObject({
    title: "Allowlist check failed",
    fields: [{ name: "Error", value: "500: unexpected status" }],
  });
  expect(posts[0]).not.toContain("ana@example.com");

  await register(t, event, "bea@example.com");
  await expect(discordPosts(t)).resolves.toHaveLength(1);

  await t.run(async (ctx) => {
    const allowlist = await ctx.db
      .query("allowlists")
      .withIndex("by_org", (q) => q.eq("orgId", organization._id))
      .unique();

    if (!allowlist) throw new Error("Expected an Allowlist");

    await ctx.db.patch("allowlists", allowlist._id, { failureNotifiedAt: Date.now() - 3_600_000 });
  });
  await register(t, event, "cara@example.com");
  await expect(discordPosts(t)).resolves.toHaveLength(2);
});

test("a failure before any Notification exists lets the first one hear the next failure", async () => {
  const { t, asAdmin, event } = await setUp();
  await configure(asAdmin);
  respondFromEndpoint(500, "");

  await register(t, event);
  await notifyOnCheckFailure(t, asAdmin);
  await register(t, event, "bea@example.com");

  await expect(discordPosts(t)).resolves.toHaveLength(1);
});

test("a Test never notifies, and a passing Test lets the next failure notify", async () => {
  const { t, asAdmin, event } = await setUp();
  await configure(asAdmin);
  await notifyOnCheckFailure(t, asAdmin);
  respondFromEndpoint(500, "");

  await asAdmin.action(api.allowlist.test, { email: "ana@example.com" });
  await expect(discordPosts(t)).resolves.toHaveLength(0);

  await register(t, event);
  await expect(discordPosts(t)).resolves.toHaveLength(1);

  respondFromEndpoint(200, JSON.stringify({ allowed: true }));
  await asAdmin.action(api.allowlist.test, { email: "ana@example.com" });
  respondFromEndpoint(500, "");
  await register(t, event, "bea@example.com");
  await expect(discordPosts(t)).resolves.toHaveLength(2);
});

test("the settings say whether a Notification reports failed checks", async () => {
  const { t, asAdmin } = await setUp();

  await expect(asAdmin.query(api.allowlist.getSettings, {})).resolves.toMatchObject({
    notifiesOnCheckFailure: false,
  });

  await notifyOnCheckFailure(t, asAdmin);

  await expect(asAdmin.query(api.allowlist.getSettings, {})).resolves.toMatchObject({
    notifiesOnCheckFailure: true,
  });
});

test("an allowlist-only Event with no saved endpoint refuses without a request", async () => {
  const { t, asAdmin, event } = await setUp();
  const logs = captureLogLines();

  await expect(register(t, event)).resolves.toEqual({ kind: "allowlist-unavailable" });
  expect(fetchMock).not.toHaveBeenCalled();
  expect(logs()).toEqual([
    expect.objectContaining({ level: "error", reason: expect.stringContaining("isn't saved") }),
  ]);

  await asAdmin.mutation(api.allowlist.update, { url: ENDPOINT });
  await asAdmin.mutation(api.allowlist.regenerateSecret, {});

  await expect(asAdmin.query(api.allowlist.getSettings, {})).resolves.toMatchObject({
    lastError: null,
  });
});

test("an empty refusal message falls back to the default", async () => {
  const { t, asAdmin, event } = await setUp();
  await asAdmin.mutation(api.allowlist.update, { url: ENDPOINT, refusalMessage: "  " });
  await asAdmin.mutation(api.allowlist.regenerateSecret, {});
  allowedResponse(false);

  await expect(register(t, event)).resolves.toEqual({
    kind: "not-allowlisted",
    email: "ana@example.com",
    message: DEFAULT_ALLOWLIST_REFUSAL_MESSAGE,
    linkUrl: null,
  });
});

test("no query returns the secret and Regenerate replaces it", async () => {
  const { t, asAdmin, event } = await setUp();
  const first = await configure(asAdmin);
  const second = await asAdmin.mutation(api.allowlist.regenerateSecret, {});

  expect(second).not.toBe(first);
  expect(second).toMatch(/^[0-9a-f]{64}$/u);

  const settings = await asAdmin.query(api.allowlist.getSettings, {});
  expect(settings).toMatchObject({ url: ENDPOINT, hasSecret: true });
  expect(JSON.stringify(settings)).not.toContain(second);

  const event_ = await asAdmin.query(api.events.queries.getById, { eventId: event._id });
  expect(JSON.stringify(event_)).not.toContain(second);

  allowedResponse(true);
  await register(t, event);
  const init = fetchMock.mock.calls[0]?.[1];
  expect(new Headers(init?.headers).get("Authorization")).toBe(`Bearer ${second}`);
});

test("only an Admin can read or change the Allowlist", async () => {
  const { t } = await setUp();

  const denied = /You do not have access to this organisation/u;

  await expect(t.query(api.allowlist.getSettings, {})).rejects.toThrow(denied);
  await expect(t.mutation(api.allowlist.update, { url: ENDPOINT })).rejects.toThrow(denied);
  await expect(t.mutation(api.allowlist.regenerateSecret, {})).rejects.toThrow(denied);
  await expect(t.action(api.allowlist.test, { email: "ana@example.com" })).rejects.toThrow(denied);
});

test("only https URLs are accepted", async () => {
  const { asAdmin } = await setUp();

  await expect(
    asAdmin.mutation(api.allowlist.update, { url: "http://club.example.com/allowlist" }),
  ).rejects.toThrow(/https/u);
  await expect(
    asAdmin.mutation(api.allowlist.update, { refusalLinkUrl: "ftp://club.example.com" }),
  ).rejects.toThrow(/https/u);
});

test("the toggle can't be turned on until the URL and secret are saved", async () => {
  const { asAdmin, event } = await setUp({ allowlistOnly: false });

  const turnOn = () =>
    asAdmin.mutation(api.events.edit.update, { eventId: event._id, allowlistOnly: true });

  const notReady = /Save the allowlist URL and secret/u;

  await expect(turnOn()).rejects.toThrow(notReady);
  await asAdmin.mutation(api.allowlist.update, { url: ENDPOINT });
  await expect(turnOn()).rejects.toThrow(notReady);
  await asAdmin.mutation(api.allowlist.regenerateSecret, {});
  await turnOn();

  await expect(
    asAdmin.query(api.events.queries.getById, { eventId: event._id }),
  ).resolves.toMatchObject({
    allowlistOnly: true,
  });
});

test("Test with an email reports the verdict and clears the last error on success", async () => {
  const { asAdmin } = await setUp();
  await configure(asAdmin);

  respondWith(401, "");
  await expect(asAdmin.action(api.allowlist.test, { email: "ana@example.com" })).resolves.toEqual({
    kind: "error",
    error: "401: unauthorised",
  });

  allowedResponse(false);
  await expect(asAdmin.action(api.allowlist.test, { email: "ana@example.com" })).resolves.toEqual({
    kind: "not-allowed",
  });
  await expect(asAdmin.query(api.allowlist.getSettings, {})).resolves.toMatchObject({
    lastError: null,
  });
});

test("Admin imports skip the check", async () => {
  const { asAdmin, event } = await setUp();
  await configure(asAdmin);

  await asAdmin.mutation(api.registrations.importBatch, {
    eventId: event._id,
    rows: [
      { rowNumber: 1, attendeeName: "Ana Ngata", attendeeEmail: "ana@example.com", answers: {} },
    ],
    sendConfirmationEmails: false,
  });
  await asAdmin.mutation(api.waitlist.importBatch, {
    eventId: event._id,
    rows: [{ rowNumber: 1, name: "Bea", email: "bea@example.com" }],
  });

  expect(fetchMock).not.toHaveBeenCalled();
});
