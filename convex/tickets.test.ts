/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import { TOTP_STEP_MS } from "./lib/totpConstants";
import schema from "./schema";
import {
  insertEvent,
  insertOrganization,
  insertAdmin,
  insertRegistration,
} from "./test/lecternFixtures";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-28T09:00:00.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

async function setUpTicket() {
  const t = convexTest(schema, modules);

  const { event, user, ticket } = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);
    const seededEvent = await insertEvent(ctx, { orgId: organization._id });
    const { user: seededAdmin } = await insertAdmin(ctx, organization._id);

    const { ticket: seededTicket } = await insertRegistration(ctx, {
      event: seededEvent,
      email: "ana@example.com",
    });

    return { event: seededEvent, user: seededAdmin, ticket: seededTicket };
  });

  return {
    t,
    event,
    ticket,
    asAdmin: t.withIdentity({ subject: user.subject }),
  };
}

async function issueCurrentPayload(
  t: ReturnType<typeof convexTest>,
  accessToken: string,
): Promise<string> {
  const issued = await t.query(api.tickets.issueRollingQrPayload, {
    accessToken,
  });

  if (!issued.payload) throw new Error("Expected a rolling QR payload");

  return issued.payload;
}

test("a current rolling QR code checks the ticket in", async () => {
  const { t, event, ticket, asAdmin } = await setUpTicket();

  const payload = await issueCurrentPayload(t, ticket.accessToken);

  const checkedIn = await asAdmin.mutation(api.tickets.checkInWithRollingQr, {
    eventId: event._id,
    payload,
  });

  expect(checkedIn.alreadyCheckedIn).toBe(false);

  const state = await t.run(async (ctx) => ({
    event: await ctx.db.get("events", event._id),
    ticket: await ctx.db.get("tickets", ticket._id),
  }));

  expect(state.event?.checkedInCount).toBe(1);
  expect(state.ticket?.checkedInAt).toBe(checkedIn.checkedInAt);
});

test("an expired rolling QR code is rejected", async () => {
  const { t, event, ticket, asAdmin } = await setUpTicket();

  const payload = await issueCurrentPayload(t, ticket.accessToken);
  vi.setSystemTime(new Date(Date.now() + TOTP_STEP_MS * 2));

  await expect(
    asAdmin.mutation(api.tickets.checkInWithRollingQr, {
      eventId: event._id,
      payload,
    }),
  ).rejects.toThrow("Ticket QR code has expired");

  const state = await t.run(async (ctx) => ({
    event: await ctx.db.get("events", event._id),
    ticket: await ctx.db.get("tickets", ticket._id),
  }));

  expect(state.event?.checkedInCount).toBe(0);
  expect(state.ticket?.checkedInAt).toBeUndefined();
});

test("checking in twice is idempotent and counts the participant once", async () => {
  const { t, event, ticket, asAdmin } = await setUpTicket();

  const first = await asAdmin.mutation(api.tickets.checkInByTicketId, {
    eventId: event._id,
    ticketId: ticket._id,
  });

  const second = await asAdmin.mutation(api.tickets.checkInByTicketId, {
    eventId: event._id,
    ticketId: ticket._id,
  });

  expect(second.alreadyCheckedIn).toBe(true);
  expect(second.checkedInAt).toBe(first.checkedInAt);

  const state = await t.run(async (ctx) => await ctx.db.get("events", event._id));
  expect(state?.checkedInCount).toBe(1);
});
