/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import {
  insertAdmin,
  insertEvent,
  insertOrganization,
  insertRegistration,
} from "./test/lecternFixtures";
import {
  CONFIRMATION_RESEND_COOLDOWN_MS,
  CONFIRMATION_RESEND_DAILY_LIMIT,
  CONFIRMATION_RESEND_WINDOW_MS,
} from "@/shared/limits";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-28T09:00:00.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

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

    return { event, user, first, second, other };
  });

  return { t, ...seeded, asAdmin: t.withIdentity({ subject: seeded.user.subject }) };
}

async function scheduledConfirmationEmails(t: ReturnType<typeof convexTest>) {
  return await t.run(async (ctx) =>
    (await ctx.db.system.query("_scheduled_functions").take(100)).filter((job) =>
      job.name.includes("sendConfirmation"),
    ),
  );
}

test("the ticket page resends the confirmation email with a fresh idempotency key", async () => {
  const { t, first } = await setUpConfirmationResends();

  await t.mutation(api.tickets.resendConfirmation, {
    accessToken: first.ticket.accessToken,
  });

  const jobs = await scheduledConfirmationEmails(t);

  expect(jobs).toHaveLength(1);
  expect(jobs[0]?.args[0]).toEqual({
    accessToken: first.ticket.accessToken,
    idempotencyKey: `confirmation:${first.ticket.accessToken}:resend:1`,
  });
});

test("an admin can resend from a participant row, but a stranger cannot", async () => {
  const { t, first, asAdmin } = await setUpConfirmationResends();

  await expect(
    t.mutation(api.registrations.resendConfirmation, {
      registrationId: first.registration._id,
    }),
  ).rejects.toThrow("access");

  await asAdmin.mutation(api.registrations.resendConfirmation, {
    registrationId: first.registration._id,
  });

  const jobs = await scheduledConfirmationEmails(t);

  expect(jobs).toHaveLength(1);
  expect(jobs[0]?.args[0]).toMatchObject({
    accessToken: first.ticket.accessToken,
  });
});

test("the cooldown shares one limit across every ticket for the same email and event", async () => {
  const { t, first, second, asAdmin } = await setUpConfirmationResends();

  await t.mutation(api.tickets.resendConfirmation, {
    accessToken: first.ticket.accessToken,
  });

  await expect(
    t.mutation(api.tickets.resendConfirmation, {
      accessToken: second.ticket.accessToken,
    }),
  ).rejects.toThrow("Please wait 10 minutes");

  await expect(
    asAdmin.mutation(api.registrations.resendConfirmation, {
      registrationId: second.registration._id,
    }),
  ).rejects.toThrow("Please wait 10 minutes");

  expect(await scheduledConfirmationEmails(t)).toHaveLength(1);
});

test("a different event has its own cooldown", async () => {
  const { t, first, other } = await setUpConfirmationResends();

  await t.mutation(api.tickets.resendConfirmation, {
    accessToken: first.ticket.accessToken,
  });
  await t.mutation(api.tickets.resendConfirmation, {
    accessToken: other.ticket.accessToken,
  });

  expect(await scheduledConfirmationEmails(t)).toHaveLength(2);
});

test("the cooldown lifts after ten minutes", async () => {
  const { t, first } = await setUpConfirmationResends();

  await t.mutation(api.tickets.resendConfirmation, {
    accessToken: first.ticket.accessToken,
  });

  vi.advanceTimersByTime(CONFIRMATION_RESEND_COOLDOWN_MS - 1);

  await expect(
    t.mutation(api.tickets.resendConfirmation, {
      accessToken: first.ticket.accessToken,
    }),
  ).rejects.toThrow("Please wait 1 minute");

  vi.advanceTimersByTime(1);
  await t.mutation(api.tickets.resendConfirmation, {
    accessToken: first.ticket.accessToken,
  });

  const jobs = await scheduledConfirmationEmails(t);

  expect(jobs).toHaveLength(2);
  expect(jobs.map((job) => job.args[0])).toEqual([
    {
      accessToken: first.ticket.accessToken,
      idempotencyKey: `confirmation:${first.ticket.accessToken}:resend:1`,
    },
    {
      accessToken: first.ticket.accessToken,
      idempotencyKey: `confirmation:${first.ticket.accessToken}:resend:2`,
    },
  ]);
});

test("the daily cap refuses more sends, then resets after twenty-four hours", async () => {
  const { t, first } = await setUpConfirmationResends();

  for (let send = 0; send < CONFIRMATION_RESEND_DAILY_LIMIT; send += 1) {
    await t.mutation(api.tickets.resendConfirmation, {
      accessToken: first.ticket.accessToken,
    });
    vi.advanceTimersByTime(CONFIRMATION_RESEND_COOLDOWN_MS);
  }

  await expect(
    t.mutation(api.tickets.resendConfirmation, {
      accessToken: first.ticket.accessToken,
    }),
  ).rejects.toThrow("too many times in the last 24 hours");

  vi.advanceTimersByTime(CONFIRMATION_RESEND_WINDOW_MS);
  await t.mutation(api.tickets.resendConfirmation, {
    accessToken: first.ticket.accessToken,
  });

  const jobs = await scheduledConfirmationEmails(t);

  expect(jobs).toHaveLength(CONFIRMATION_RESEND_DAILY_LIMIT + 1);
  expect(jobs.at(-1)?.args[0]).toEqual({
    accessToken: first.ticket.accessToken,
    idempotencyKey: `confirmation:${first.ticket.accessToken}:resend:${CONFIRMATION_RESEND_DAILY_LIMIT + 1}`,
  });
});

test("an unknown ticket token cannot send an email", async () => {
  const { t } = await setUpConfirmationResends();

  await expect(
    t.mutation(api.tickets.resendConfirmation, { accessToken: "missing-token" }),
  ).rejects.toThrow("Ticket not found");
});
