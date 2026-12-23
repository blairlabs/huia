/// <reference types="vite/client" />
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { TOTP_STEP_MS } from "@/convex/lib/totpConstants";
import {
  checkInTicket,
  ticketCheckInRefusalMessage,
  transitionTicketCheckIn,
  undoTicketCheckIn,
} from "@/convex/lib/checkIn";
import type { TicketCheckInError } from "@/convex/lib/checkIn";
import { Match, Result } from "effect";
import schema from "@/convex/schema";
import {
  insertEvent,
  insertOrganization,
  insertAdmin,
  insertRegistration,
} from "@/convex/test/huiaFixtures";
import type { TestConvexApp } from "@/convex/test/huiaFixtures";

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

async function issueCurrentPayload(t: TestConvexApp, accessToken: string): Promise<string> {
  const issued = await t.action(api.ticketActions.issueRollingQrPayload, {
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
  expect(state.ticket?.hasCheckIn).toBe(true);
  expect(state.ticket?.checkIns[event.activeCheckInSessionId]).toMatchObject({
    at: checkedIn.checkedInAt,
  });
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
  expect(state.ticket?.hasCheckIn).toBe(false);
  expect(state.ticket?.checkIns).toEqual({});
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

async function seededMembershipId(): Promise<Id<"memberships">> {
  const t = convexTest(schema, modules);

  return await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const { membership } = await insertAdmin(ctx, org._id);

    return membership._id;
  });
}

test("check-in moves a fresh ticket to checked in", async () => {
  const membershipId = await seededMembershipId();

  expect(
    transitionTicketCheckIn(
      {},
      { type: "check-in-requested", sessionId: "s_1", at: 10, membershipId },
    ),
  ).toEqual({
    kind: "checked-in",
    sessionId: "s_1",
    checkedInAt: 10,
    membershipId,
    nextCheckIns: { s_1: { at: 10, by: membershipId } },
    becameUniqueAttendee: true,
  });
});

test("check-in on an already checked-in ticket is an idempotent result", async () => {
  const membershipId = await seededMembershipId();

  expect(
    transitionTicketCheckIn(
      { s_1: { at: 5, by: membershipId } },
      { type: "check-in-requested", sessionId: "s_1", at: 10, membershipId },
    ),
  ).toEqual({ kind: "already-checked-in", sessionId: "s_1", checkedInAt: 5 });
});

test("undo returns a checked-in ticket and ignores a fresh one", async () => {
  const membershipId = await seededMembershipId();

  expect(
    transitionTicketCheckIn(
      { s_1: { at: 5, by: membershipId } },
      { type: "undo-requested", sessionId: "s_1", at: 10 },
    ),
  ).toEqual({
    kind: "undone",
    sessionId: "s_1",
    previousCheckedInAt: 5,
    nextCheckIns: {},
    lostLastCheckIn: true,
  });
  expect(transitionTicketCheckIn({}, { type: "undo-requested", sessionId: "s_1", at: 10 })).toEqual(
    {
      kind: "not-checked-in",
      sessionId: "s_1",
    },
  );
});

test("undoing a check-in clears the ticket and decrements the counter", async () => {
  const { t, event, ticket, asAdmin } = await setUpTicket();

  await asAdmin.mutation(api.tickets.checkInByTicketId, {
    eventId: event._id,
    ticketId: ticket._id,
  });
  await asAdmin.mutation(api.tickets.undoCheckIn, { ticketId: ticket._id });

  const state = await t.run(async (ctx) => ({
    event: await ctx.db.get("events", event._id),
    ticket: await ctx.db.get("tickets", ticket._id),
  }));

  expect(state.event?.checkedInCount).toBe(0);
  expect(state.ticket?.hasCheckIn).toBe(false);
  expect(state.ticket?.checkIns).toEqual({});
});

test("undoing a check-in that never happened changes nothing", async () => {
  const { t, event, ticket, asAdmin } = await setUpTicket();

  await asAdmin.mutation(api.tickets.undoCheckIn, { ticketId: ticket._id });

  const state = await t.run(async (ctx) => ({
    event: await ctx.db.get("events", event._id),
    ticket: await ctx.db.get("tickets", ticket._id),
  }));

  expect(state.event?.checkedInCount).toBe(0);
  expect(state.ticket?.hasCheckIn).toBe(false);
  expect(state.ticket?.checkIns).toEqual({});
});

test("a ticket can be checked in again after an undo", async () => {
  const { t, event, ticket, asAdmin } = await setUpTicket();

  await asAdmin.mutation(api.tickets.checkInByTicketId, {
    eventId: event._id,
    ticketId: ticket._id,
  });
  await asAdmin.mutation(api.tickets.undoCheckIn, { ticketId: ticket._id });

  const checkedIn = await asAdmin.mutation(api.tickets.checkInByTicketId, {
    eventId: event._id,
    ticketId: ticket._id,
  });

  expect(checkedIn.alreadyCheckedIn).toBe(false);

  const state = await t.run(async (ctx) => ({
    event: await ctx.db.get("events", event._id),
    ticket: await ctx.db.get("tickets", ticket._id),
  }));

  expect(state.event?.checkedInCount).toBe(1);
  expect(state.ticket?.hasCheckIn).toBe(true);
  expect(state.ticket?.checkIns[event.activeCheckInSessionId]).toMatchObject({
    at: checkedIn.checkedInAt,
  });
});

test("a refreshed QR code remains usable after the previous code expires", async () => {
  const { t, event, ticket, asAdmin } = await setUpTicket();
  const original = await issueCurrentPayload(t, ticket.accessToken);

  vi.setSystemTime(new Date(Date.now() + TOTP_STEP_MS * 3));

  const refreshed = await issueCurrentPayload(t, ticket.accessToken);

  expect(refreshed).not.toBe(original);
  await expect(
    asAdmin.mutation(api.tickets.checkInWithRollingQr, { eventId: event._id, payload: original }),
  ).rejects.toThrow("Ticket QR code has expired");
  await expect(
    asAdmin.mutation(api.tickets.checkInWithRollingQr, { eventId: event._id, payload: refreshed }),
  ).resolves.toMatchObject({ alreadyCheckedIn: false });
});

test("QR issuance refuses an unknown ticket access token", async () => {
  const { t } = await setUpTicket();

  await expect(
    t.action(api.ticketActions.issueRollingQrPayload, { accessToken: "unknown" }),
  ).rejects.toThrow("Ticket not found");
});

test("a ticket links to its event page and organisation links only while the event is public", async () => {
  const t = convexTest(schema, modules);

  const instagram = {
    id: "instagram-1",
    platform: "instagram" as const,
    url: "https://instagram.com/example.collective",
  };

  const { published, draft } = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);
    await ctx.db.patch("organizations", organization._id, { links: [instagram] });
    const publicEvent = await insertEvent(ctx, { orgId: organization._id, slug: "workshop" });
    const draftEvent = await insertEvent(ctx, { orgId: organization._id, status: "draft" });

    return {
      published: (await insertRegistration(ctx, { event: publicEvent })).ticket,
      draft: (await insertRegistration(ctx, { event: draftEvent })).ticket,
    };
  });

  const publishedTicket = await t.query(api.tickets.getByAccessToken, {
    accessToken: published.accessToken,
  });

  const draftTicket = await t.query(api.tickets.getByAccessToken, {
    accessToken: draft.accessToken,
  });

  expect(publishedTicket?.event.slug).toBe("workshop");
  expect(publishedTicket?.org.links).toEqual([instagram]);
  expect(draftTicket?.event.slug).toBeNull();
});

async function restrictTicket(
  t: TestConvexApp,
  ticketId: Id<"tickets">,
  kind: "suspended" | "void",
): Promise<void> {
  await t.run(async (ctx) => {
    const disputeId = await ctx.db.insert("paymentDisputes", {
      stripeDisputeId: `dp_${kind}`,
      status: "needs_response",
      amountCents: 2500,
      updatedAt: Date.now(),
    });

    await ctx.db.patch("tickets", ticketId, { restriction: { kind, disputeId } });
  });
}

async function checkInState(t: TestConvexApp, eventId: Id<"events">, ticketId: Id<"tickets">) {
  return await t.run(async (ctx) => ({
    checkedInCount: (await ctx.db.get("events", eventId))?.checkedInCount,
    checkIns: (await ctx.db.get("tickets", ticketId))?.checkIns,
    auditEntries: (await ctx.db.query("auditLog").take(5)).length,
  }));
}

test("a suspended or void ticket is refused at the door without a check-in or audit entry", async () => {
  const { t, event, ticket, asAdmin } = await setUpTicket();

  await restrictTicket(t, ticket._id, "suspended");
  await expect(
    asAdmin.mutation(api.tickets.checkInByTicketId, { eventId: event._id, ticketId: ticket._id }),
  ).rejects.toThrow("Ticket suspended: payment is disputed");

  await restrictTicket(t, ticket._id, "void");
  await expect(
    asAdmin.mutation(api.tickets.checkInByTicketId, { eventId: event._id, ticketId: ticket._id }),
  ).rejects.toThrow("Ticket void: entry is not permitted");

  expect(await checkInState(t, event._id, ticket._id)).toEqual({
    checkedInCount: 0,
    checkIns: {},
    auditEntries: 0,
  });
});

test("a checked-in ticket that is later suspended keeps its check-in when undo is refused", async () => {
  const { t, event, ticket, asAdmin } = await setUpTicket();

  await asAdmin.mutation(api.tickets.checkInByTicketId, {
    eventId: event._id,
    ticketId: ticket._id,
  });

  const before = await checkInState(t, event._id, ticket._id);

  await restrictTicket(t, ticket._id, "suspended");
  await expect(asAdmin.mutation(api.tickets.undoCheckIn, { ticketId: ticket._id })).rejects.toThrow(
    "Cannot undo check-in while this ticket is suspended or void",
  );

  expect(await checkInState(t, event._id, ticket._id)).toEqual(before);
});

test("a refused check-in rolls back the rest of a participant edit", async () => {
  const { t, event, ticket, asAdmin } = await setUpTicket();

  await restrictTicket(t, ticket._id, "void");
  await expect(
    asAdmin.mutation(api.registrations.update, {
      registrationId: ticket.registrationId,
      attendeeName: "Renamed Participant",
      checkedIn: true,
    }),
  ).rejects.toThrow("Ticket void: entry is not permitted");

  const registration = await t.run(
    async (ctx) => await ctx.db.get("registrations", ticket.registrationId),
  );

  expect(registration?.attendeeName).not.toBe("Renamed Participant");
  expect(await checkInState(t, event._id, ticket._id)).toEqual({
    checkedInCount: 0,
    checkIns: {},
    auditEntries: 0,
  });
});

function checkInFailure(result: Result.Result<unknown, TicketCheckInError>) {
  return Result.match(result, {
    onSuccess: () => null,
    onFailure: Match.valueTags({
      CheckInSessionUnavailableError: (error) => ({
        failure: "session-unavailable",
        operation: error.operation,
        reason: error.reason,
        eventId: error.eventId,
        sessionId: error.sessionId,
        message: error.message,
        refusal: ticketCheckInRefusalMessage(error),
      }),
      TicketRestrictedError: (error) => ({
        failure: "ticket-restricted",
        operation: error.operation,
        reason: error.reason,
        ticketId: error.ticketId,
        message: error.message,
        refusal: ticketCheckInRefusalMessage(error),
      }),
    }),
  });
}

test("refused check-ins and undos come back as typed failures without writing", async () => {
  const t = convexTest(schema, modules);

  const outcome = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);

    const event = await insertEvent(ctx, {
      orgId: organization._id,
      checkInSessions: [
        { id: "s_day1", name: "Day 1", checkedInCount: 0 },
        { id: "s_day2", name: "Day 2", checkedInCount: 0, deletingAt: Date.now() },
      ],
      activeCheckInSessionId: "s_day1",
    });

    const { membership } = await insertAdmin(ctx, organization._id);
    const { ticket } = await insertRegistration(ctx, { event, email: "ana@example.com" });

    const disputeId = await ctx.db.insert("paymentDisputes", {
      stripeDisputeId: "dp_void",
      status: "lost",
      amountCents: 2500,
      updatedAt: Date.now(),
    });

    const voided = {
      ...ticket,
      restriction: { kind: "void" as const, disputeId },
      checkIns: { s_day1: { at: Date.now(), by: membership._id } },
    };

    return {
      eventId: event._id,
      ticketId: ticket._id,
      unknownSession: checkInFailure(
        await checkInTicket(ctx, ticket, event, membership._id, { sessionId: "s_gone" }),
      ),
      deletingSession: checkInFailure(
        await undoTicketCheckIn(ctx, ticket, event, { sessionId: "s_day2" }),
      ),
      voidCheckIn: checkInFailure(await checkInTicket(ctx, voided, event, membership._id)),
      voidUndo: checkInFailure(await undoTicketCheckIn(ctx, voided, event)),
      suspendedCheckIn: checkInFailure(
        await checkInTicket(
          ctx,
          { ...ticket, restriction: { kind: "suspended" as const, disputeId } },
          event,
          membership._id,
        ),
      ),
      stored: await ctx.db.get("tickets", ticket._id),
    };
  });

  expect(outcome.unknownSession).toEqual({
    failure: "session-unavailable",
    operation: "checkInTicket",
    reason: "SessionNotFound",
    eventId: outcome.eventId,
    sessionId: "s_gone",
    message: expect.stringContaining("s_gone does not exist"),
    refusal: "Check-in session not found. Choose another session.",
  });
  expect(outcome.deletingSession).toEqual({
    failure: "session-unavailable",
    operation: "undoTicketCheckIn",
    reason: "SessionDeleting",
    eventId: outcome.eventId,
    sessionId: "s_day2",
    message: expect.stringContaining("s_day2 is being deleted"),
    refusal: "This check-in session is being deleted. Choose another session.",
  });
  expect(outcome.voidCheckIn).toEqual({
    failure: "ticket-restricted",
    operation: "checkInTicket",
    reason: "TicketVoid",
    ticketId: outcome.ticketId,
    message: expect.stringContaining("is void"),
    refusal: "Ticket void: entry is not permitted",
  });
  expect(outcome.voidUndo).toMatchObject({
    failure: "ticket-restricted",
    operation: "undoTicketCheckIn",
    reason: "TicketVoid",
    refusal: "Cannot undo check-in while this ticket is suspended or void",
  });
  expect(outcome.voidCheckIn?.message).not.toContain("dispute");
  expect(outcome.voidUndo?.message).not.toContain("dispute");
  expect(outcome.suspendedCheckIn).toMatchObject({
    reason: "TicketSuspended",
    message: expect.stringContaining("is suspended"),
    refusal:
      "Ticket suspended: payment is disputed. Entry is not permitted until an admin restores the ticket.",
  });
  expect(outcome.stored?.checkIns).toEqual({});
});

test("an Event whose active check-in session is missing is a defect, not a refused check-in", async () => {
  const t = convexTest(schema, modules);

  await expect(
    t.run(async (ctx) => {
      const organization = await insertOrganization(ctx);
      const event = await insertEvent(ctx, { orgId: organization._id });
      const { membership } = await insertAdmin(ctx, organization._id);
      const { ticket } = await insertRegistration(ctx, { event, email: "ana@example.com" });

      await checkInTicket(
        ctx,
        ticket,
        { ...event, activeCheckInSessionId: "s_missing" },
        membership._id,
      );
    }),
  ).rejects.toThrow("Event active check-in session not found");
});
