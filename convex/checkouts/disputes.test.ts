/// <reference types="vite/client" />
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { api, internal } from "@/convex/_generated/api";
import schema from "@/convex/schema";
import {
  insertAdmin,
  insertEvent,
  insertOrganization,
  insertRegistration,
  nextSubmissionKey,
  eventCheckInCounts,
} from "@/convex/test/huiaFixtures.testHelper";
import { itemAt } from "@/shared/item-at-test-helper";

const modules = import.meta.glob(["/convex/**/*.ts", "!/convex/**/*.test.ts"]);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-16T00:00:00Z"));
});

afterEach(() => vi.useRealTimers());

async function setupDispute() {
  const t = convexTest(schema, modules);

  const fixture = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);

    const event = await insertEvent(ctx, {
      orgId: org._id,
      capacity: 1,
    });

    await ctx.db.patch("events", event._id, { startDate: Date.UTC(2026, 11, 1) });
    const { user } = await insertAdmin(ctx, org._id);

    const { ticket, registration } = await insertRegistration(ctx, {
      event,
      email: "buyer@example.com",
    });

    await ctx.db.patch("events", event._id, { registeredCount: 1 });

    const checkoutId = await ctx.db.insert("checkoutSessions", {
      eventId: event._id,
      attendeeName: registration.attendeeName,
      attendeeEmail: registration.attendeeEmail,
      fieldValues: {},
      amountCents: 2500,
      searchText: "",
      status: "completed",
      detail: {
        kind: "completed",
        registrationId: registration._id,
        completedAt: Date.now(),
        ticketHandoffOpen: false,
      },
      stripeSessionId: "cs_dispute",
      stripePaymentIntentId: "pi_dispute",
      submissionKey: nextSubmissionKey(),
      stripeExpiresAt: 0,
      expiresAt: Date.now(),
      updatedAt: Date.now(),
    });

    return { ticket, registration, event, user, checkoutId };
  });

  const dispute = {
    stripeDisputeId: "dp_test",
    stripePaymentIntentId: "pi_dispute",
    checkoutId: fixture.checkoutId,
    amountCents: 500,
  };

  return { t, ...fixture, dispute, admin: t.withIdentity({ subject: fixture.user.subject }) };
}

test("a partial dispute blocks fresh QR, existing QR and manual check-in without releasing the place", async () => {
  const { t, admin, ticket, event, dispute } = await setupDispute();

  const qr = await t.action(api.ticketActions.issueRollingQrPayload, {
    accessToken: ticket.accessToken,
  });

  expect(qr.payload).toBeTruthy();
  await t.mutation(internal.checkouts.disputes.recordDispute, {
    ...dispute,
    status: "needs_response",
  });
  await expect(
    t.action(api.ticketActions.issueRollingQrPayload, { accessToken: ticket.accessToken }),
  ).rejects.toThrow("Ticket not found");
  await expect(
    admin.mutation(api.tickets.checkInWithRollingQr, {
      eventId: event._id,
      payload: qr.payload ?? "",
    }),
  ).rejects.toThrow("Ticket suspended");
  await expect(
    admin.mutation(api.tickets.checkInByTicketId, { eventId: event._id, ticketId: ticket._id }),
  ).rejects.toThrow("Ticket suspended");
  const current = await t.run(async (ctx) => await ctx.db.get("events", event._id));
  expect(current?.registeredCount).toBe(1);

  const publicTicket = await t.query(api.tickets.getByAccessToken, {
    accessToken: ticket.accessToken,
  });

  expect(publicTicket?.restriction).toBe("suspended");
});

test("winning leaves entry suspended until an authorised Admin restores it", async () => {
  const { t, admin, ticket, dispute, event } = await setupDispute();
  await t.mutation(internal.checkouts.disputes.recordDispute, {
    ...dispute,
    status: "needs_response",
  });
  await expect(
    admin.mutation(api.checkouts.disputes.decideDisputedTicket, {
      ticketId: ticket._id,
      decision: "restore",
    }),
  ).rejects.toThrow("dispute must close");
  await t.mutation(internal.checkouts.disputes.recordDispute, { ...dispute, status: "won" });
  await expect(
    t.mutation(api.checkouts.disputes.decideDisputedTicket, {
      ticketId: ticket._id,
      decision: "restore",
    }),
  ).rejects.toThrow("You do not have access to this organisation");
  await admin.mutation(api.checkouts.disputes.decideDisputedTicket, {
    ticketId: ticket._id,
    decision: "restore",
  });
  await admin.mutation(api.tickets.checkInByTicketId, { eventId: event._id, ticketId: ticket._id });
  await t.mutation(internal.checkouts.disputes.recordDispute, {
    ...dispute,
    status: "needs_response",
  });
  const current = await t.run(async (ctx) => await ctx.db.get("tickets", ticket._id));
  expect(current?.restriction).toBeUndefined();
});

test("a lost dispute releases capacity exactly once and retains Registration and check-in history", async () => {
  const { t, admin, ticket, dispute, event, registration } = await setupDispute();
  await admin.mutation(api.tickets.checkInByTicketId, { eventId: event._id, ticketId: ticket._id });
  await t.mutation(internal.checkouts.disputes.recordDispute, { ...dispute, status: "lost" });
  await t.mutation(internal.checkouts.disputes.recordDispute, { ...dispute, status: "lost" });

  const current = await t.run(async (ctx) => ({
    ticket: await ctx.db.get("tickets", ticket._id),
    event: await ctx.db.get("events", event._id),
    counts: await eventCheckInCounts(ctx, event._id),
    registration: await ctx.db.get("registrations", registration._id),
  }));

  expect(current.ticket?.restriction?.kind).toBe("void");
  expect(current.ticket?.hasCheckIn).toBe(true);
  expect(current.registration).not.toBeNull();
  expect(current.event?.registeredCount).toBe(0);
  expect(current.event?.releasedRegistrationCount).toBe(1);
  expect(current.counts.checkedInCount).toBe(1);
  await expect(
    admin.mutation(api.checkouts.disputes.decideDisputedTicket, {
      ticketId: ticket._id,
      decision: "restore",
    }),
  ).rejects.toThrow("Only a suspended ticket");
  await admin.mutation(api.registrations.remove, { registrationId: registration._id });
  const afterDelete = await t.run(async (ctx) => await ctx.db.get("events", event._id));
  expect(afterDelete?.registeredCount).toBe(0);
  expect(afterDelete?.releasedRegistrationCount).toBe(0);
});

test("an Admin can permanently void after a win, and a duplicate cannot restore it", async () => {
  const { t, admin, ticket, dispute } = await setupDispute();
  await t.mutation(internal.checkouts.disputes.recordDispute, { ...dispute, status: "won" });
  await admin.mutation(api.checkouts.disputes.decideDisputedTicket, {
    ticketId: ticket._id,
    decision: "void",
  });
  await t.mutation(internal.checkouts.disputes.recordDispute, { ...dispute, status: "won" });
  const current = await t.run(async (ctx) => await ctx.db.get("tickets", ticket._id));
  expect(current?.restriction?.kind).toBe("void");
});

test("a dispute cannot recreate a Registration deleted by an Admin", async () => {
  const { t, admin, registration, dispute } = await setupDispute();
  await admin.mutation(api.registrations.remove, { registrationId: registration._id });
  await t.mutation(internal.checkouts.disputes.recordDispute, { ...dispute, status: "won" });
  expect(await t.run(async (ctx) => await ctx.db.query("tickets").take(10))).toEqual([]);
  expect(
    await t.mutation(internal.checkouts.lifecycle.complete, { stripeSessionId: "cs_dispute" }),
  ).toEqual({ kind: "already-completed" });
});

test("an unmatched dispute is recorded without changing any Ticket", async () => {
  const { t, ticket, dispute } = await setupDispute();
  await t.mutation(internal.checkouts.disputes.recordDispute, {
    ...dispute,
    checkoutId: null,
    status: "lost",
  });
  expect(
    (await t.run(async (ctx) => await ctx.db.get("tickets", ticket._id)))?.restriction,
  ).toBeUndefined();
  expect(await t.run(async (ctx) => await ctx.db.query("paymentDisputes").take(10))).toHaveLength(
    1,
  );
});

test("duplicate dispute deliveries schedule no duplicate buyer emails", async () => {
  const { t, dispute } = await setupDispute();
  await t.mutation(internal.checkouts.disputes.recordDispute, {
    ...dispute,
    status: "needs_response",
  });

  const jobs = await t.run(
    async (ctx) => await ctx.db.system.query("_scheduled_functions").take(100),
  );

  await t.mutation(internal.checkouts.disputes.recordDispute, {
    ...dispute,
    status: "needs_response",
  });
  expect(
    await t.run(async (ctx) => await ctx.db.system.query("_scheduled_functions").take(100)),
  ).toHaveLength(jobs.length);
  expect(jobs.filter((job) => job.name.includes("sendTicketValidity"))).toHaveLength(1);
});

test("voiding after the Event starts retains attendance and capacity counts", async () => {
  const { t, dispute, event } = await setupDispute();
  await t.run(
    async (ctx) => await ctx.db.patch("events", event._id, { startDate: Date.UTC(2026, 10, 15) }),
  );
  await t.mutation(internal.checkouts.disputes.recordDispute, { ...dispute, status: "lost" });
  expect((await t.run(async (ctx) => await ctx.db.get("events", event._id)))?.registeredCount).toBe(
    1,
  );
});

test("an Admin from another Organisation cannot restore a Ticket", async () => {
  const { t, dispute, ticket } = await setupDispute();

  const outsider = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);

    return (await insertAdmin(ctx, org._id)).user;
  });

  await t.mutation(internal.checkouts.disputes.recordDispute, { ...dispute, status: "won" });
  await expect(
    t
      .withIdentity({ subject: outsider.subject })
      .mutation(api.checkouts.disputes.decideDisputedTicket, {
        ticketId: ticket._id,
        decision: "restore",
      }),
  ).rejects.toThrow("You do not have access to this organisation");
});

test("retained void Registrations remain in attendance and campaign recipient totals", async () => {
  const { t, admin, ticket, dispute, event } = await setupDispute();
  await admin.mutation(api.tickets.checkInByTicketId, { eventId: event._id, ticketId: ticket._id });
  await t.mutation(internal.checkouts.disputes.recordDispute, { ...dispute, status: "lost" });
  expect(await admin.query(api.analytics.forEvent, { eventId: event._id })).toMatchObject({
    registrations: 1,
    checkedIn: 1,
    attendanceRate: 1,
  });
  expect(
    await admin.query(api.communications.campaigns.composeData, { eventId: event._id }),
  ).toMatchObject({ recipientCount: 1 });
});

test("the success page reports a missing Ticket even after its token handoff closes", async () => {
  const { t, admin, registration } = await setupDispute();
  await admin.mutation(api.registrations.remove, { registrationId: registration._id });
  expect(
    await t.query(api.checkouts.lifecycle.statusBySession, { stripeSessionId: "cs_dispute" }),
  ).toEqual({ status: "unavailable" });
});

test("all disputes must be won before entry can be restored", async () => {
  const { t, admin, ticket, dispute, event } = await setupDispute();
  await t.mutation(internal.checkouts.disputes.recordDispute, {
    ...dispute,
    stripeDisputeId: "dp_first",
    status: "needs_response",
  });
  await t.mutation(internal.checkouts.disputes.recordDispute, {
    ...dispute,
    stripeDisputeId: "dp_second",
    status: "won",
  });
  expect(
    await admin.query(api.checkouts.disputes.disputedTicket, { ticketId: ticket._id }),
  ).toMatchObject({ canDecide: false });
  await expect(
    admin.mutation(api.checkouts.disputes.decideDisputedTicket, {
      ticketId: ticket._id,
      decision: "restore",
    }),
  ).rejects.toThrow("dispute");
  await expect(
    admin.mutation(api.tickets.checkInByTicketId, { eventId: event._id, ticketId: ticket._id }),
  ).rejects.toThrow("Ticket suspended");
  await t.mutation(internal.checkouts.disputes.recordDispute, {
    ...dispute,
    stripeDisputeId: "dp_first",
    status: "won",
  });
  await admin.mutation(api.checkouts.disputes.decideDisputedTicket, {
    ticketId: ticket._id,
    decision: "restore",
  });
});

test("editing a checked-in disputed Registration preserves attendance", async () => {
  const { t, admin, ticket, dispute, event, registration } = await setupDispute();
  await admin.mutation(api.tickets.checkInByTicketId, { eventId: event._id, ticketId: ticket._id });
  await t.mutation(internal.checkouts.disputes.recordDispute, {
    ...dispute,
    status: "needs_response",
  });
  await admin.mutation(api.registrations.update, {
    registrationId: registration._id,
    attendeeName: "Updated buyer",
    attendeeEmail: registration.attendeeEmail,
    answers: {},
    checkedIn: true,
  });
  expect(
    (await t.run(async (ctx) => await ctx.db.get("registrations", registration._id)))?.attendeeName,
  ).toBe("Updated buyer");
  expect((await t.run(async (ctx) => await ctx.db.get("tickets", ticket._id)))?.hasCheckIn).toBe(
    true,
  );
});

test("a stale dispute status does not replace a later review state", async () => {
  const { t, dispute } = await setupDispute();
  await t.mutation(internal.checkouts.disputes.recordDispute, {
    ...dispute,
    status: "under_review",
  });
  await t.mutation(internal.checkouts.disputes.recordDispute, {
    ...dispute,
    status: "needs_response",
  });
  expect(
    itemAt(await t.run(async (ctx) => await ctx.db.query("paymentDisputes").take(10)), 0).status,
  ).toBe("under_review");
});

test.each(["appeal_needs_response", "appeal_under_review"] as const)(
  "formal %s disputes are stored and suspend entry",
  async (status) => {
    const { t, dispute, ticket } = await setupDispute();
    await t.mutation(internal.checkouts.disputes.recordDispute, { ...dispute, status });
    expect(
      itemAt(await t.run(async (ctx) => await ctx.db.query("paymentDisputes").take(10)), 0).status,
    ).toBe(status);
    expect(
      (await t.run(async (ctx) => await ctx.db.get("tickets", ticket._id)))?.restriction?.kind,
    ).toBe("suspended");
  },
);

test("a restricted Ticket cannot lose its check-in history through Undo", async () => {
  const { t, admin, ticket, dispute, event } = await setupDispute();
  await admin.mutation(api.tickets.checkInByTicketId, { eventId: event._id, ticketId: ticket._id });
  await t.mutation(internal.checkouts.disputes.recordDispute, {
    ...dispute,
    status: "needs_response",
  });
  await expect(admin.mutation(api.tickets.undoCheckIn, { ticketId: ticket._id })).rejects.toThrow(
    "Cannot undo check-in",
  );
});
