/// <reference types="vite/client" />
import { register as registerResend } from "@convex-dev/resend/test";
import { Effect, Result } from "effect";
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { z } from "zod";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { components, internal } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { sendConfirmationEmail } from "@/convex/communications/emails";
import { runConvexAction } from "@/convex/lib/actionRuntime";
import { resendApiTestLayer } from "@/convex/lib/resendApi";
import { EmailConfigError } from "@/convex/lib/resendErrors";
import { casesHandled } from "@/shared/defects";
import { icsUtcStamp } from "@/shared/event-ics";
import { itemAt } from "@/shared/item-at-test-helper";
import schema from "@/convex/schema";
import {
  insertEvent,
  insertOrganization,
  insertPaymentDispute,
  insertRegistration,
} from "@/convex/test/huiaFixtures.testHelper";
import { captureLogLines, loggedLines } from "@/convex/lib/log.testHelper";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

const NOV_18 = Date.UTC(2026, 10, 18);

const fetchMock = vi.fn<typeof fetch>();

const resendRequestBody = z.object({
  attachments: z.array(
    z.object({ filename: z.string(), content_type: z.string(), content: z.string() }),
  ),
});

const EMAIL = "ana@example.com";

/** SHA-256 of `EMAIL`. */
const EMAIL_HASH = "8e43ca37701228e74983efdbd0cff5c16b3b1e5d4e29a7c05626d4d25a018e11";

function confirmationKey(ticketId: Id<"tickets">, recipientHash = EMAIL_HASH): string {
  return `confirmation:${ticketId}:${recipientHash}`;
}

beforeEach(() => {
  vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  vi.stubEnv("RESEND_API_KEY", "");
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.restoreAllMocks();
  fetchMock.mockReset();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function setUp(event: Partial<Doc<"events">> = {}) {
  const t = convexTest(schema, modules);
  registerResend(t);

  const { ticket } = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);
    const inserted = await insertEvent(ctx, { orgId: organization._id });
    await ctx.db.patch("events", inserted._id, { name: "Spring Gala", ...event });
    const updated = await ctx.db.get("events", inserted._id);

    if (!updated) throw new Error("Event fixture is missing");

    return await insertRegistration(ctx, { event: updated, email: "ana@example.com" });
  });

  const sendConfirmation = () =>
    t.action(internal.communications.emails.sendConfirmation, {
      accessToken: ticket.accessToken,
    });

  return { t, ticket, sendConfirmation };
}

async function outboxAttachments(t: Awaited<ReturnType<typeof setUp>>["t"]) {
  const emails = await t.run(async (ctx) => await ctx.db.query("devOutbox").take(5));

  return emails.map((email) => email.attachments ?? []);
}

test("a confirmation for a dated event attaches the event's .ics", async () => {
  const { t, ticket, sendConfirmation } = await setUp({
    startDate: NOV_18,
    location: "Town Hall",
  });

  await sendConfirmation();

  const [attachments] = await outboxAttachments(t);

  expect(attachments).toEqual([
    expect.objectContaining({
      filename: "spring-gala.ics",
      contentType: "text/calendar; charset=utf-8",
    }),
  ]);

  const lines = attachments?.[0]?.text.split("\r\n");

  expect(lines).toContain("DTSTART;VALUE=DATE:20261118");
  expect(lines).toContain("LOCATION:Town Hall");
  expect(lines).toContain(`UID:ticket-${ticket.accessToken}@huia.app`);
});

async function outboxText(t: Awaited<ReturnType<typeof setUp>>["t"]) {
  const [email] = await t.run(async (ctx) => await ctx.db.query("devOutbox").take(1));

  return (email?.html ?? "").replaceAll(/<!--.*?-->/g, "");
}

test("a confirmation says when and where the event is", async () => {
  const { t, sendConfirmation } = await setUp({
    startDate: NOV_18,
    startTime: 19 * 60,
    location: "Town Hall",
  });

  await sendConfirmation();

  const text = await outboxText(t);

  expect(text).toContain("When: Wednesday, 18 November 2026 at 7:00 pm");
  expect(text).toContain("Where: Town Hall");
});

test("a confirmation leaves out a date and place that are not set", async () => {
  const { t, sendConfirmation } = await setUp({ location: undefined });

  await sendConfirmation();

  const text = await outboxText(t);

  expect(text).toContain("Spring Gala");
  expect(text).not.toContain("When:");
  expect(text).not.toContain("Where:");
});

async function outboxCalendarLinks(t: Awaited<ReturnType<typeof setUp>>["t"]) {
  const [email] = await t.run(async (ctx) => await ctx.db.query("devOutbox").take(1));

  const hrefs = [...(email?.html ?? "").matchAll(/href="([^"]+)"/g)].map(([, href]) =>
    (href ?? "").replaceAll("&amp;", "&"),
  );

  const link = (host: string) => {
    const href = hrefs.find((candidate) => candidate.startsWith(host));

    if (href === undefined) throw new Error(`No ${host} link in the email`);

    return href;
  };

  return {
    google: link("https://calendar.google.com/"),
    outlook: link("https://outlook.live.com/"),
  };
}

test("a confirmation's Google and Outlook links point to the event page, never the ticket", async () => {
  const { t, ticket, sendConfirmation } = await setUp({ startDate: NOV_18, slug: "spring-gala" });

  await sendConfirmation();

  const { google, outlook } = await outboxCalendarLinks(t);

  expect(new URL(google).searchParams.get("details")).toMatch(/\/events\/spring-gala$/);
  expect(new URL(outlook).searchParams.get("body")).toMatch(/\/events\/spring-gala$/);
  expect(google).not.toContain(ticket.accessToken);
  expect(outlook).not.toContain(ticket.accessToken);

  const [attachments] = await outboxAttachments(t);

  expect(attachments?.[0]?.text).toContain(`/t/${ticket.accessToken}`);
});

test("a draft event's calendar links carry no event page", async () => {
  const { t, ticket, sendConfirmation } = await setUp({ startDate: NOV_18, status: "draft" });

  await sendConfirmation();

  const { google, outlook } = await outboxCalendarLinks(t);

  expect(new URL(google).searchParams.has("details")).toBe(false);
  expect(new URL(outlook).searchParams.has("body")).toBe(false);
  expect(google).not.toContain(ticket.accessToken);
  expect(outlook).not.toContain(ticket.accessToken);
});

test("a confirmation for an undated event has no attachment and reports it was queued", async () => {
  const { t, sendConfirmation } = await setUp();

  await expect(sendConfirmation()).resolves.toEqual({ kind: "sent", handoff: "queued" });
  expect(fetchMock).not.toHaveBeenCalled();
  expect(await outboxAttachments(t)).toEqual([[]]);
});

async function suspendTicket(
  t: Awaited<ReturnType<typeof setUp>>["t"],
  ticketId: Id<"tickets">,
): Promise<void> {
  await t.run(async (ctx) => {
    const { _id: disputeId } = await insertPaymentDispute(ctx);

    await ctx.db.patch("tickets", ticketId, { restriction: { kind: "suspended", disputeId } });
  });
}

test("a suspended ticket's resent email has no calendar attachment", async () => {
  const { t, ticket } = await setUp({ startDate: NOV_18 });

  await suspendTicket(t, ticket._id);

  const resendId = await t.run(
    async (ctx) =>
      await ctx.db.insert("confirmationResends", {
        eventId: ticket.eventId,
        email: EMAIL,
        lastRequestedAt: Date.now(),
        recentRequestTimes: [Date.now()],
        totalCount: 1,
      }),
  );

  await t.action(internal.communications.emails.sendConfirmation, {
    accessToken: ticket.accessToken,
    resend: { resendId, resendNumber: 1 },
  });

  expect(await outboxAttachments(t)).toEqual([[]]);
});

test("Resend gets the .ics once, retries a network error and a rate limit, and the component tracks the send", async () => {
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.useFakeTimers();
  fetchMock
    .mockRejectedValueOnce(new TypeError("fetch failed"))
    .mockResolvedValueOnce(new Response("rate limited", { status: 429 }))
    .mockResolvedValueOnce(Response.json({ id: "re_123" }));

  const { t, ticket, sendConfirmation } = await setUp({ startDate: NOV_18 });

  const first = sendConfirmation();
  const progress = { settled: false };

  const markSettled = () => {
    progress.settled = true;
  };

  void first.then(markSettled, markSettled);

  while (!progress.settled) await vi.advanceTimersByTimeAsync(500);

  await expect(first).resolves.toEqual({ kind: "sent", handoff: "sent" });
  await expect(sendConfirmation()).resolves.toEqual({ kind: "sent", handoff: "sent" });

  expect(fetchMock).toHaveBeenCalledTimes(3);

  const [url, init] = fetchMock.mock.calls[2] ?? [];
  const body = resendRequestBody.parse(await new Response(init?.body).json());

  expect(url).toEqual(new URL("https://api.resend.com/emails"));
  expect(
    fetchMock.mock.calls.map(([, sent]) => new Headers(sent?.headers).get("Idempotency-Key")),
  ).toEqual(Array.from({ length: 3 }, () => confirmationKey(ticket._id)));
  expect(body.attachments).toEqual([
    expect.objectContaining({
      filename: "spring-gala.ics",
      content_type: "text/calendar; charset=utf-8",
    }),
  ]);
  expect(atob(body.attachments[0]?.content ?? "")).toContain("DTSTART;VALUE=DATE:20261118");

  const claims = await t.run(async (ctx) => await ctx.db.query("manualEmails").take(5));

  expect(claims).toHaveLength(1);
  await expect(
    t.query(components.resend.lib.get, { emailId: claims[0]?.resendEmailId ?? "" }),
  ).resolves.toMatchObject({ status: "sent", resendId: "re_123" });
});

function icsStamp(attachments: { content: string }[]): string | undefined {
  return /DTSTAMP:(\S+)/u.exec(atob(attachments[0]?.content ?? ""))?.[1];
}

test("a retried resend posts the same .ics bytes, stamped later than the first confirmation", async () => {
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.useFakeTimers();
  let resendUp = false;

  fetchMock.mockImplementation(async () =>
    resendUp
      ? Response.json({ id: "re_789" })
      : await Promise.reject(new TypeError("fetch failed")),
  );

  const { t, ticket, sendConfirmation } = await setUp({ startDate: NOV_18 });
  vi.advanceTimersByTime(60_000);
  const requestedAt = Date.now();

  const resendId = await t.run(
    async (ctx) =>
      await ctx.db.insert("confirmationResends", {
        eventId: ticket.eventId,
        email: "ana@example.com",
        lastRequestedAt: requestedAt,
        recentRequestTimes: [requestedAt],
        totalCount: 1,
      }),
  );

  const send = () =>
    t.action(internal.communications.emails.sendConfirmation, {
      accessToken: ticket.accessToken,
      resend: { resendId, resendNumber: 1 },
    });

  const first = send();
  const progress = { settled: false };

  const markSettled = () => {
    progress.settled = true;
  };

  void first.then(markSettled, markSettled);

  while (!progress.settled) await vi.advanceTimersByTimeAsync(500);

  await expect(first).resolves.toEqual({ kind: "unavailable" });

  vi.advanceTimersByTime(60_000);
  resendUp = true;
  await expect(send()).resolves.toEqual({ kind: "sent", handoff: "sent" });

  const bodies = await Promise.all(
    fetchMock.mock.calls.map(
      async ([, init]) =>
        resendRequestBody.parse(await new Response(init?.body).json()).attachments,
    ),
  );

  expect(bodies.length).toBeGreaterThan(1);
  expect(new Set(bodies.map((attachments) => JSON.stringify(attachments))).size).toBe(1);

  fetchMock.mockClear();
  await expect(sendConfirmation()).resolves.toEqual({ kind: "sent", handoff: "sent" });

  const [, confirmationInit] = fetchMock.mock.calls[0] ?? [];

  const confirmation = resendRequestBody.parse(
    await new Response(confirmationInit?.body).json(),
  ).attachments;

  expect(requestedAt).toBeGreaterThan(ticket._creationTime);
  expect(icsStamp(confirmation)).toBe(icsUtcStamp(ticket._creationTime));
  expect(icsStamp(bodies[0] ?? [])).toBe(icsUtcStamp(requestedAt));
});

test("a confirmation Resend rejects is logged once with its ticket", async () => {
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("APP_URL", "https://huia.example.com");
  fetchMock.mockResolvedValueOnce(new Response("invalid domain", { status: 422 }));

  const { ticket, sendConfirmation } = await setUp({ startDate: NOV_18 });
  const logs = captureLogLines();

  await expect(sendConfirmation()).resolves.toEqual({ kind: "rejected" });
  expect(logs()).toEqual([
    expect.objectContaining({
      level: "error",
      reason: "Rejected",
      status: 422,
      idempotencyKey: confirmationKey(ticket._id),
    }),
  ]);
});

test("a confirmation that email delivery isn't configured for is logged once with its ticket", async () => {
  vi.stubEnv("CONVEX_CLOUD_URL", "https://example.convex.cloud");
  const { ticket, sendConfirmation } = await setUp({ startDate: NOV_18 });
  const logs = captureLogLines();

  await expect(sendConfirmation()).resolves.toEqual({ kind: "not-configured" });
  expect(logs()).toEqual([
    expect.objectContaining({
      level: "error",
      reason: "TransportNotConfigured",
      idempotencyKey: confirmationKey(ticket._id),
    }),
  ]);
  expect(JSON.stringify(logs())).not.toContain(ticket.accessToken);
});

test("a confirmation sent without APP_URL is logged, because its ticket link does not work", async () => {
  vi.stubEnv("CONVEX_CLOUD_URL", "https://example.convex.cloud");
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("APP_URL", "");
  fetchMock.mockResolvedValueOnce(Response.json({ id: "re_789" }));

  const { ticket, sendConfirmation } = await setUp({ startDate: NOV_18 });
  const logs = captureLogLines();

  await expect(sendConfirmation()).resolves.toEqual({ kind: "sent", handoff: "sent" });
  expect(logs()).toEqual([
    {
      level: "error",
      message: expect.stringContaining("APP_URL is not set"),
      ticketId: ticket._id,
      reason: "AppUrlMissing",
    },
  ]);
});

test("sendConfirmation returns typed kind outcomes for missing, suppressed, unconfigured, rejected, and unavailable sends", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});

  const { t, ticket, sendConfirmation } = await setUp({ startDate: NOV_18 });

  await expect(
    t.action(internal.communications.emails.sendConfirmation, { accessToken: "missing-token" }),
  ).resolves.toEqual({ kind: "missing" });

  await t.run(async (ctx) => {
    await ctx.db.insert("emailSuppressions", { address: "ana@example.com", reason: "hard_bounce" });
  });

  await expect(sendConfirmation()).resolves.toEqual({
    kind: "suppressed",
    reason: "hard_bounce",
  });

  vi.stubEnv("CONVEX_CLOUD_URL", "https://example.convex.cloud");
  vi.stubEnv("RESEND_API_KEY", "");

  await expect(sendConfirmation()).resolves.toEqual({ kind: "not-configured" });

  await t.action(async (ctx) => {
    const unconfigured = await runConvexAction(
      sendConfirmationEmail(ctx, { accessToken: ticket.accessToken }).pipe(
        Effect.result,
        Effect.provide(resendApiTestLayer),
      ),
      casesHandled,
    );

    const unconfiguredError = Result.isFailure(unconfigured) ? unconfigured.failure : null;

    expect(unconfiguredError).toBeInstanceOf(EmailConfigError);
    expect(unconfiguredError).toMatchObject({
      operation: "sendConfirmationEmail",
      reason: "TransportNotConfigured",
    });
  });

  await t.run(async (ctx) => {
    const existing = await ctx.db
      .query("emailSuppressions")
      .withIndex("by_address", (q) => q.eq("address", "ana@example.com"))
      .unique();

    if (existing) await ctx.db.delete("emailSuppressions", existing._id);
  });

  vi.stubEnv("RESEND_API_KEY", "re_test");
  fetchMock.mockResolvedValueOnce(new Response("invalid domain", { status: 422 }));

  await expect(sendConfirmation()).resolves.toEqual({ kind: "rejected" });

  vi.useFakeTimers();
  fetchMock.mockImplementation(() =>
    Promise.resolve(new Response("service unavailable", { status: 503 })),
  );

  const unavailable = sendConfirmation();
  const progress = { settled: false };

  const markSettled = () => {
    progress.settled = true;
  };

  void unavailable.then(markSettled, markSettled);

  while (!progress.settled) await vi.advanceTimersByTimeAsync(500);

  await expect(unavailable).resolves.toEqual({ kind: "unavailable" });
  expect(loggedLines(logged)).toContainEqual(
    expect.objectContaining({
      message: expect.stringContaining("delivery is unconfirmed"),
      idempotencyKey: confirmationKey(ticket._id),
    }),
  );
});

test("sendConfirmation propagates unexpected defects instead of turning them into kind outcomes", async () => {
  vi.stubEnv("RESEND_API_KEY", "re_test");

  const t = convexTest(schema, modules);

  const { ticket } = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);
    const event = await insertEvent(ctx, { orgId: organization._id });
    await ctx.db.patch("events", event._id, { startDate: NOV_18 });
    const updated = await ctx.db.get("events", event._id);

    if (!updated) throw new Error("Event fixture is missing");

    return await insertRegistration(ctx, { event: updated, email: "ana@example.com" });
  });

  await expect(
    t.action(internal.communications.emails.sendConfirmation, {
      accessToken: ticket.accessToken,
    }),
  ).rejects.toThrow("resend");
});

test("sendScheduledConfirmation succeeds on sent/missing/suppressed and rejects with a safe error on delivery failures", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const { t, ticket } = await setUp({ startDate: NOV_18 });

  await expect(
    t.action(internal.communications.emails.sendScheduledConfirmation, {
      accessToken: ticket.accessToken,
    }),
  ).resolves.toBeNull();

  await expect(
    t.action(internal.communications.emails.sendScheduledConfirmation, {
      accessToken: "missing-token",
    }),
  ).resolves.toBeNull();

  vi.stubEnv("CONVEX_CLOUD_URL", "https://example.convex.cloud");
  vi.stubEnv("RESEND_API_KEY", "");

  await expect(
    t.action(internal.communications.emails.sendScheduledConfirmation, {
      accessToken: ticket.accessToken,
    }),
  ).rejects.toThrow("Email delivery is not configured");

  vi.stubEnv("RESEND_API_KEY", "re_test");
  fetchMock.mockResolvedValueOnce(new Response("invalid domain", { status: 422 }));

  await expect(
    t.action(internal.communications.emails.sendScheduledConfirmation, {
      accessToken: ticket.accessToken,
    }),
  ).rejects.toThrow("The confirmation email could not be sent because the email service rejected");

  await t.run(async (ctx) => {
    await ctx.db.insert("emailSuppressions", { address: "ana@example.com", reason: "complaint" });
  });

  await expect(
    t.action(internal.communications.emails.sendScheduledConfirmation, {
      accessToken: ticket.accessToken,
    }),
  ).resolves.toBeNull();
  expect(logged).toHaveBeenCalled();
});

/** Lets a call running on fake timers finish, half a second at a time. */
async function settled<T>(work: Promise<T>): Promise<T> {
  const progress = { done: false };

  const markDone = () => {
    progress.done = true;
  };

  void work.then(markDone, markDone);

  while (!progress.done) await vi.advanceTimersByTimeAsync(500);

  return await work;
}

/** Returns the pending tries of a first confirmation email, soonest first. */
async function pendingTries(t: Awaited<ReturnType<typeof setUp>>["t"]) {
  const jobs = await t.run(
    async (ctx) => await ctx.db.system.query("_scheduled_functions").take(50),
  );

  return jobs.filter(
    (job) => job.state.kind === "pending" && job.name.endsWith("sendScheduledConfirmation"),
  );
}

function rateLimited(retryAfter: string): Promise<Response> {
  return Promise.resolve(
    new Response("rate limited", { status: 429, headers: { "retry-after": retryAfter } }),
  );
}

test("a first confirmation Resend keeps refusing for being over its limit is sent once Resend takes it", async () => {
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.useFakeTimers();

  const { t, ticket } = await setUp({ startDate: NOV_18 });
  const refusals = 10;

  for (let refusal = 0; refusal < refusals; refusal += 1) {
    fetchMock.mockImplementationOnce(() => rateLimited("1"));
  }

  fetchMock.mockResolvedValueOnce(Response.json({ id: "re_123" }));

  await t.run(
    async (ctx) =>
      await ctx.scheduler.runAfter(0, internal.communications.emails.sendScheduledConfirmation, {
        accessToken: ticket.accessToken,
      }),
  );
  await settled(t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(1000)));

  expect(fetchMock).toHaveBeenCalledTimes(refusals + 1);
  expect(
    new Set(
      fetchMock.mock.calls.map(([, sent]) => new Headers(sent?.headers).get("Idempotency-Key")),
    ),
  ).toEqual(new Set([confirmationKey(ticket._id)]));

  const claims = await t.run(async (ctx) => await ctx.db.query("manualEmails").take(5));

  await expect(
    t.query(components.resend.lib.get, { emailId: itemAt(claims, 0).resendEmailId }),
  ).resolves.toMatchObject({ status: "sent", resendId: "re_123" });
});

test.each([
  { wait: "an hour", seconds: 3600 },
  { wait: "most of a day", seconds: 22.5 * 3600 },
])("when Resend asks to wait $wait, a later try is scheduled for then", async ({ seconds }) => {
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.useFakeTimers();
  fetchMock.mockImplementation(() => rateLimited(String(seconds)));

  const { t, ticket } = await setUp({ startDate: NOV_18 });
  const startedAt = Date.now();

  await t.action(internal.communications.emails.sendScheduledConfirmation, {
    accessToken: ticket.accessToken,
  });

  const tries = await pendingTries(t);
  const waitedMs = itemAt(tries, 0).scheduledTime - startedAt;

  expect(fetchMock).toHaveBeenCalledOnce();
  expect(tries).toHaveLength(1);
  expect(waitedMs).toBeGreaterThanOrEqual(seconds * 1000);
  expect(waitedMs).toBeLessThan(seconds * 1000 + 10 * 60 * 1000);
});

test("a first confirmation stops being tried before Resend forgets its idempotency key, and fails its job", async () => {
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.useFakeTimers();
  fetchMock.mockImplementation(() =>
    Promise.resolve(new Response("service unavailable", { status: 503 })),
  );

  const { t, ticket } = await setUp({ startDate: NOV_18 });
  const logs = captureLogLines();

  await expect(
    settled(
      t.action(internal.communications.emails.sendScheduledConfirmation, {
        accessToken: ticket.accessToken,
        retry: { firstTriedAt: Date.now() - 23 * 60 * 60 * 1000, tries: 90 },
      }),
    ),
  ).rejects.toThrow("temporarily unavailable");

  expect(await pendingTries(t)).toEqual([]);
  expect(logs()).toContainEqual(
    expect.objectContaining({
      message: expect.stringContaining("delivery is unconfirmed"),
      idempotencyKey: confirmationKey(ticket._id),
    }),
  );
});

/** Has Resend refuse a first confirmation until its job schedules another try, and returns a way to run that try. */
async function refusedOnce() {
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.useFakeTimers();
  fetchMock.mockImplementation(() => rateLimited("60"));

  const { t, ticket } = await setUp({ startDate: NOV_18 });

  await settled(
    t.action(internal.communications.emails.sendScheduledConfirmation, {
      accessToken: ticket.accessToken,
    }),
  );

  expect(await pendingTries(t)).toHaveLength(1);

  fetchMock.mockReset();
  fetchMock.mockImplementation(() => Promise.resolve(Response.json({ id: "re_123" })));

  const tryAgain = async () => {
    await settled(t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(1000)));
  };

  return { t, ticket, tryAgain };
}

test("a first confirmation being tried again goes to the current address, under a key of its own", async () => {
  const { t, ticket, tryAgain } = await refusedOnce();

  await t.run(
    async (ctx) =>
      await ctx.db.patch("registrations", ticket.registrationId, {
        attendeeEmail: "moved@example.com",
      }),
  );
  await tryAgain();

  const [, init] = itemAt(fetchMock.mock.calls, 0);
  const key = new Headers(init?.headers).get("Idempotency-Key");

  expect(fetchMock).toHaveBeenCalledOnce();
  expect(await new Response(init?.body).json()).toMatchObject({ to: ["moved@example.com"] });
  expect(key).toMatch(new RegExp(`^confirmation:${ticket._id}:[0-9a-f]{64}$`));
  expect(key).not.toBe(confirmationKey(ticket._id));
});

test("a first confirmation is not tried again once the registration is deleted", async () => {
  const { t, ticket, tryAgain } = await refusedOnce();

  await t.run(async (ctx) => {
    await ctx.db.delete("tickets", ticket._id);
    await ctx.db.delete("registrations", ticket.registrationId);
  });
  await tryAgain();

  expect(fetchMock).not.toHaveBeenCalled();
});

test("a first confirmation is not tried again once the event is being deleted", async () => {
  const { t, ticket, tryAgain } = await refusedOnce();

  await t.run(
    async (ctx) => await ctx.db.patch("events", ticket.eventId, { deletingAt: Date.now() }),
  );
  await tryAgain();

  expect(fetchMock).not.toHaveBeenCalled();
});

test("a first confirmation is not tried again once the ticket is suspended", async () => {
  const { t, ticket, tryAgain } = await refusedOnce();

  await suspendTicket(t, ticket._id);
  await tryAgain();

  expect(fetchMock).not.toHaveBeenCalled();
});

test.each([
  { problem: "a bad API key", status: 401, body: "" },
  { problem: "a sender domain that isn't verified", status: 403, body: "" },
  { problem: "a bad address", status: 422, body: "" },
  {
    problem: "a key already used for a different email",
    status: 409,
    body: JSON.stringify({ name: "invalid_idempotent_request" }),
  },
])("$problem fails a first confirmation at once", async ({ status, body }) => {
  vi.stubEnv("RESEND_API_KEY", "re_test");
  fetchMock.mockImplementation(() => Promise.resolve(new Response(body, { status })));

  const { t, ticket } = await setUp({ startDate: NOV_18 });
  const logs = captureLogLines();

  await expect(
    t.action(internal.communications.emails.sendScheduledConfirmation, {
      accessToken: ticket.accessToken,
    }),
  ).rejects.toThrow("rejected the request");

  expect(fetchMock).toHaveBeenCalledOnce();
  expect(await pendingTries(t)).toEqual([]);
  expect(logs()).toContainEqual(expect.objectContaining({ level: "error", status }));
});
