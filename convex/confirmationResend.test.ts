/// <reference types="vite/client" />
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { api, internal } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { ActionCtx } from "@/convex/_generated/server";
import { runConvexAction } from "@/convex/lib/actionRuntime";
import { captureLogLines } from "@/convex/lib/log.testHelper";
import schema from "@/convex/schema";
import {
  confirmationResendFailureMessage,
  reserveConfirmationResend,
  sendConfirmationResend,
} from "@/convex/lib/confirmationResends";
import type { ConfirmationResendRefusal } from "@/convex/lib/confirmationResends";
import { casesHandled } from "@/shared/defects";
import { CONFIRMATION_RESEND_COOLDOWN_MS, CONFIRMATION_RESEND_WINDOW_MS } from "@/shared/limits";
import { Effect, Match, Result } from "effect";
import {
  insertAdmin,
  insertEvent,
  insertOrganization,
  insertRegistration,
} from "@/convex/test/huiaFixtures";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

beforeEach(() => {
  useLocalEmailTransport();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-28T09:00:00.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

function useLocalEmailTransport() {
  vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  vi.stubEnv("RESEND_API_KEY", "");
}

async function outboxEmails(t: Awaited<ReturnType<typeof setUpConfirmationResends>>["t"]) {
  return await t.run(async (ctx) => await ctx.db.query("devOutbox").take(20));
}

async function setUpConfirmationResends() {
  const t = convexTest(schema, modules);

  const seeded = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);
    const event = await insertEvent(ctx, { orgId: organization._id });
    const otherEvent = await insertEvent(ctx, { orgId: organization._id });
    const { user } = await insertAdmin(ctx, organization._id);

    const first = await insertRegistration(ctx, { event, email: "ana@example.com" });
    const second = await insertRegistration(ctx, { event, email: "ana@example.com" });
    const other = await insertRegistration(ctx, { event: otherEvent, email: "ana@example.com" });

    return { event, otherEvent, user, first, second, other };
  });

  return { t, ...seeded, asAdmin: t.withIdentity({ subject: seeded.user.subject }) };
}

async function readResend(
  t: Awaited<ReturnType<typeof setUpConfirmationResends>>["t"],
  eventId: Id<"events">,
) {
  return await t.run(
    async (ctx) =>
      await ctx.db
        .query("confirmationResends")
        .withIndex("by_event_and_email", (q) =>
          q.eq("eventId", eventId).eq("email", "ana@example.com"),
        )
        .unique(),
  );
}

test("the ticket page reserves a resend and reports when email delivery is unavailable", async () => {
  const { t, event, first } = await setUpConfirmationResends();

  vi.stubEnv("CONVEX_CLOUD_URL", "https://example.convex.cloud");

  const logs = captureLogLines();

  await expect(
    t.action(api.ticketActions.resendConfirmation, {
      requestId: crypto.randomUUID(),
      accessToken: first.ticket.accessToken,
    }),
  ).rejects.toThrow("Email delivery is not configured");
  expect(logs()).toEqual([
    expect.objectContaining({ level: "error", operation: "sendConfirmationEmail" }),
  ]);
  expect(await readResend(t, event._id)).toMatchObject({
    email: "ana@example.com",
    totalCount: 1,
  });
});

test("an admin can resend from a participant row, but a stranger cannot", async () => {
  const { t, first, asAdmin } = await setUpConfirmationResends();

  await expect(
    t.action(api.registrations.resendConfirmation, {
      registrationId: first.registration._id,
    }),
  ).rejects.toThrow("access");

  const result = await asAdmin.action(api.registrations.resendConfirmation, {
    registrationId: first.registration._id,
  });

  expect(result).toEqual({ status: "sent", handoff: "queued" });
});

test("the cooldown shares one limit across every ticket for the same email and event", async () => {
  const { t, first, second, asAdmin } = await setUpConfirmationResends();

  await t.action(api.ticketActions.resendConfirmation, {
    requestId: crypto.randomUUID(),
    accessToken: first.ticket.accessToken,
  });

  const logs = captureLogLines();

  await expect(
    t.action(api.ticketActions.resendConfirmation, {
      requestId: crypto.randomUUID(),
      accessToken: second.ticket.accessToken,
    }),
  ).rejects.toThrow("Please wait 10 minutes");

  await expect(
    asAdmin.action(api.registrations.resendConfirmation, {
      registrationId: second.registration._id,
    }),
  ).rejects.toThrow("Please wait 10 minutes");
  expect(logs()).toEqual([]);
});

test("a different event has its own cooldown", async () => {
  const { t, event, otherEvent, first, other } = await setUpConfirmationResends();

  await t.action(api.ticketActions.resendConfirmation, {
    requestId: crypto.randomUUID(),
    accessToken: first.ticket.accessToken,
  });
  await t.action(api.ticketActions.resendConfirmation, {
    requestId: crypto.randomUUID(),
    accessToken: other.ticket.accessToken,
  });

  expect((await readResend(t, event._id))?.totalCount).toBe(1);
  expect((await readResend(t, otherEvent._id))?.totalCount).toBe(1);
});

test("the cooldown lifts after ten minutes", async () => {
  const { t, event, first } = await setUpConfirmationResends();

  await t.action(api.ticketActions.resendConfirmation, {
    requestId: crypto.randomUUID(),
    accessToken: first.ticket.accessToken,
  });

  vi.setSystemTime(new Date("2026-10-28T09:09:59.999Z"));

  await expect(
    t.action(api.ticketActions.resendConfirmation, {
      requestId: crypto.randomUUID(),
      accessToken: first.ticket.accessToken,
    }),
  ).rejects.toThrow("Please wait 1 minute");

  vi.setSystemTime(new Date("2026-10-28T09:10:00.000Z"));
  await t.action(api.ticketActions.resendConfirmation, {
    requestId: crypto.randomUUID(),
    accessToken: first.ticket.accessToken,
  });

  expect((await readResend(t, event._id))?.totalCount).toBe(2);
});

test("a retried confirmation or resend sends one email", async () => {
  useLocalEmailTransport();
  const { t, event, first } = await setUpConfirmationResends();
  const accessToken = first.ticket.accessToken;

  await t.action(internal.communications.emails.sendConfirmation, { accessToken });
  await t.action(internal.communications.emails.sendConfirmation, { accessToken });

  const reserved = await t.mutation(internal.lib.confirmationResends.reserve, {
    eventId: event._id,
    email: "ana@example.com",
  });

  if (reserved.kind !== "reserved") throw new Error("Expected the first resend to be reserved");

  const resend = reserved.reservation;

  await t.action(internal.communications.emails.sendConfirmation, { accessToken, resend });
  await t.action(internal.communications.emails.sendConfirmation, { accessToken, resend });

  expect(await outboxEmails(t)).toHaveLength(2);
});

test("a corrected email keeps the ticket and its first resend sends a new email", async () => {
  useLocalEmailTransport();
  const { t, event, first } = await setUpConfirmationResends();

  await t.action(api.ticketActions.resendConfirmation, {
    requestId: crypto.randomUUID(),
    accessToken: first.ticket.accessToken,
  });
  await t.run(async (ctx) => {
    await ctx.db.patch("registrations", first.registration._id, {
      attendeeEmail: "new@example.com",
    });
  });
  await t.action(api.ticketActions.resendConfirmation, {
    requestId: crypto.randomUUID(),
    accessToken: first.ticket.accessToken,
  });

  const emails = await outboxEmails(t);

  expect(emails.map((email) => email.to)).toEqual(["ana@example.com", "new@example.com"]);
  expect((await readResend(t, event._id))?.totalCount).toBe(1);
});

test("the daily cap slides instead of resetting at a fixed boundary", async () => {
  const { t, event, first } = await setUpConfirmationResends();

  const resend = () =>
    t.action(api.ticketActions.resendConfirmation, {
      requestId: crypto.randomUUID(),
      accessToken: first.ticket.accessToken,
    });

  await resend();
  const firstRequestedAt = new Date("2026-10-28T09:00:00.000Z").getTime();

  for (let send = 0; send < 4; send += 1) {
    vi.setSystemTime(firstRequestedAt + (23 * 60 + 20 + send * 10) * 60_000);
    await resend();
  }

  vi.setSystemTime(firstRequestedAt + 24 * 60 * 60_000);
  await expect(resend()).rejects.toThrow("too many times in the last 24 hours");

  vi.advanceTimersByTime(60_000);
  await resend();

  expect((await readResend(t, event._id))?.totalCount).toBe(6);
});

test("an unknown ticket token cannot send an email", async () => {
  const { t } = await setUpConfirmationResends();

  await expect(
    t.action(api.ticketActions.resendConfirmation, {
      requestId: crypto.randomUUID(),
      accessToken: "missing-token",
    }),
  ).rejects.toThrow("Ticket not found");
});

test("a resend reserved after its event is deleted leaves no record behind", async () => {
  const { t, event, first } = await setUpConfirmationResends();

  const resolved = await t.query(internal.lib.functionGuards.resolveTicketByAccessToken, {
    accessToken: first.ticket.accessToken,
  });

  if (!resolved) throw new Error("Expected the seeded ticket to resolve");

  await t.mutation(internal.events.lifecycle.cascadeDelete, { eventId: event._id });

  await expect(
    t.mutation(internal.lib.confirmationResends.reserve, {
      eventId: resolved.ticket.eventId,
      email: resolved.registration.attendeeEmail,
    }),
  ).resolves.toEqual({ kind: "event-not-found" });

  const remaining = await t.run(async (ctx) => await ctx.db.query("confirmationResends").take(10));

  expect(remaining).toHaveLength(0);
});

function resendRefusal(result: Result.Result<unknown, ConfirmationResendRefusal>) {
  return Result.match(result, {
    onSuccess: () => null,
    onFailure: (error) => ({
      ...Match.valueTags(error, {
        ConfirmationResendRateLimitedError: (limited) => ({
          failure: "rate-limited",
          reason: limited.reason,
          retryAfterMs: limited.retryAfterMs,
        }),
        ConfirmationResendEventNotFoundError: (missing) => ({
          failure: "event-not-found",
          reason: missing.reason,
          retryAfterMs: null,
        }),
      }),
      eventId: error.eventId,
      refusal: confirmationResendFailureMessage(error),
      diagnostic: error.message,
    }),
  });
}

test("refused resend reservations come back as typed failures without writing", async () => {
  const { t, event } = await setUpConfirmationResends();
  const start = Date.now();
  const email = "ana@example.com";

  const outcome = await t.run(async (ctx) => {
    const firstReserved = Result.isSuccess(
      await reserveConfirmationResend(ctx, event._id, email, start),
    );

    const cooldown = resendRefusal(
      await reserveConfirmationResend(ctx, event._id, email, start + 60_000),
    );

    for (let send = 1; send < 5; send += 1) {
      await reserveConfirmationResend(
        ctx,
        event._id,
        email,
        start + send * CONFIRMATION_RESEND_COOLDOWN_MS,
      );
    }

    const dailyAt = start + 5 * CONFIRMATION_RESEND_COOLDOWN_MS;
    const daily = resendRefusal(await reserveConfirmationResend(ctx, event._id, email, dailyAt));

    const stored = await ctx.db
      .query("confirmationResends")
      .withIndex("by_event_and_email", (q) => q.eq("eventId", event._id).eq("email", email))
      .unique();

    await ctx.db.delete("events", event._id);

    const missing = resendRefusal(
      await reserveConfirmationResend(ctx, event._id, "ben@example.com", dailyAt),
    );

    return { firstReserved, cooldown, daily, missing, totalCount: stored?.totalCount, dailyAt };
  });

  expect(outcome.firstReserved).toBe(true);
  expect(outcome.cooldown).toEqual({
    failure: "rate-limited",
    reason: "Cooldown",
    retryAfterMs: CONFIRMATION_RESEND_COOLDOWN_MS - 60_000,
    eventId: event._id,
    refusal: "Please wait 9 minutes before emailing this ticket again",
    diagnostic: `The confirmation resend was refused by its Cooldown limit (retry after ${CONFIRMATION_RESEND_COOLDOWN_MS - 60_000} ms).`,
  });
  expect(outcome.daily).toEqual({
    failure: "rate-limited",
    reason: "DailyLimit",
    retryAfterMs: start + CONFIRMATION_RESEND_WINDOW_MS - outcome.dailyAt + 1,
    eventId: event._id,
    refusal: "This ticket has been emailed too many times in the last 24 hours. Try again later.",
    diagnostic: `The confirmation resend was refused by its DailyLimit limit (retry after ${start + CONFIRMATION_RESEND_WINDOW_MS - outcome.dailyAt + 1} ms).`,
  });
  expect(outcome.missing).toEqual({
    failure: "event-not-found",
    reason: "EventNotFound",
    retryAfterMs: null,
    eventId: event._id,
    refusal: "Event not found",
    diagnostic: `The confirmation resend was refused because Event ${event._id} no longer exists.`,
  });
  expect(outcome.totalCount).toBe(5);
});

test("a duplicated resend record is a defect, not a refused resend", async () => {
  const { t, event } = await setUpConfirmationResends();

  await expect(
    t.run(async (ctx) => {
      for (let copy = 0; copy < 2; copy += 1) {
        await ctx.db.insert("confirmationResends", {
          eventId: event._id,
          email: "ana@example.com",
          lastRequestedAt: 0,
          recentRequestTimes: [],
          totalCount: 1,
        });
      }

      await reserveConfirmationResend(ctx, event._id, "ana@example.com", Date.now());
    }),
  ).rejects.toThrow("unique() query returned more than one");
});

test("a daily-capped resend succeeds exactly when its retry time arrives", async () => {
  const { t, event } = await setUpConfirmationResends();
  const start = Date.now();
  const email = "ana@example.com";

  const outcome = await t.run(async (ctx) => {
    for (let send = 0; send < 5; send += 1) {
      await reserveConfirmationResend(
        ctx,
        event._id,
        email,
        start + send * CONFIRMATION_RESEND_COOLDOWN_MS,
      );
    }

    const dailyAt = start + 5 * CONFIRMATION_RESEND_COOLDOWN_MS;

    const retryAfterMs =
      resendRefusal(await reserveConfirmationResend(ctx, event._id, email, dailyAt))
        ?.retryAfterMs ?? 0;

    const early = resendRefusal(
      await reserveConfirmationResend(ctx, event._id, email, dailyAt + retryAfterMs - 1),
    );

    const onTime = await reserveConfirmationResend(ctx, event._id, email, dailyAt + retryAfterMs);

    return {
      retryAt: dailyAt + retryAfterMs,
      early: early?.reason,
      onTime: Result.isSuccess(onTime),
    };
  });

  expect(outcome).toEqual({
    retryAt: start + CONFIRMATION_RESEND_WINDOW_MS + 1,
    early: "DailyLimit",
    onTime: true,
  });
});

test("a failed confirmation handoff names its reason without addressing a reader", async () => {
  const { t, event, first } = await setUpConfirmationResends();

  const messages = await t.action(async (ctx) => {
    const kinds = ["not-configured", "rejected", "unavailable"] as const;

    return await Promise.all(
      kinds.map(async (kind) => {
        const runAction: ActionCtx["runAction"] = () => Promise.resolve({ kind });

        const sent = await runConvexAction(
          sendConfirmationResend(
            { ...ctx, runAction },
            {
              eventId: event._id,
              email: `${kind}@example.com`,
              accessToken: first.ticket.accessToken,
            },
          ).pipe(Effect.result),
          casesHandled,
        );

        return Result.isFailure(sent) ? sent.failure.message : null;
      }),
    );
  });

  expect(messages).toEqual([
    "The confirmation resend used a resend slot but email is not configured.",
    "The confirmation resend used a resend slot but Resend rejected the email.",
    "The confirmation resend used a resend slot but Resend was unavailable, so delivery is uncertain.",
  ]);
});

test("a retried ticket page resend with the same request id sends one email and spends one slot", async () => {
  useLocalEmailTransport();
  const { t, event, first } = await setUpConfirmationResends();

  const resend = () =>
    t.action(api.ticketActions.resendConfirmation, {
      accessToken: first.ticket.accessToken,
      requestId: "7d9f1c1e-5b8a-4f43-9a51-2a0c3c8f0b6e",
    });

  await resend();
  vi.advanceTimersByTime(60_000);
  await expect(resend()).resolves.toEqual({ status: "sent", handoff: "queued" });

  expect(await outboxEmails(t)).toHaveLength(1);
  expect((await readResend(t, event._id))?.totalCount).toBe(1);
});

test("a ticket page resend retried after a delivery failure reuses its reservation", async () => {
  const { t, event, first } = await setUpConfirmationResends();

  const resend = () =>
    t.action(api.ticketActions.resendConfirmation, {
      accessToken: first.ticket.accessToken,
      requestId: "1b4e28ba-2fa1-41d2-883f-0016d3cca427",
    });

  vi.stubEnv("CONVEX_CLOUD_URL", "https://example.convex.cloud");
  await expect(resend()).rejects.toThrow("Email delivery is not configured");

  useLocalEmailTransport();
  await expect(resend()).resolves.toEqual({ status: "sent", handoff: "queued" });

  expect(await outboxEmails(t)).toHaveLength(1);
  expect((await readResend(t, event._id))?.totalCount).toBe(1);
});

test("a ticket page request id stops replaying once another resend is reserved or a day passes", async () => {
  const { t, event, first, asAdmin } = await setUpConfirmationResends();
  const requestId = "6f1c2d3e-4a5b-4c6d-8e7f-9a0b1c2d3e4f";

  const resend = () =>
    t.action(api.ticketActions.resendConfirmation, {
      accessToken: first.ticket.accessToken,
      requestId,
    });

  await resend();
  vi.advanceTimersByTime(CONFIRMATION_RESEND_COOLDOWN_MS);
  await asAdmin.action(api.registrations.resendConfirmation, {
    registrationId: first.registration._id,
  });
  await expect(resend()).rejects.toThrow("Please wait 10 minutes");

  vi.advanceTimersByTime(CONFIRMATION_RESEND_COOLDOWN_MS);
  await resend();
  vi.advanceTimersByTime(CONFIRMATION_RESEND_WINDOW_MS);
  await resend();

  expect((await readResend(t, event._id))?.totalCount).toBe(4);
});

test("a ticket page resend refuses a request id that is not a UUID", async () => {
  const { t, first } = await setUpConfirmationResends();

  await expect(
    t.action(api.ticketActions.resendConfirmation, {
      accessToken: first.ticket.accessToken,
      requestId: "not-a-uuid",
    }),
  ).rejects.toThrow("Reload the page and try again.");
});
