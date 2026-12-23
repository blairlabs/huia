/// <reference types="vite/client" />
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import type { FunctionReturnType } from "convex/server";
import type { Doc } from "@/convex/_generated/dataModel";
import { api, internal } from "@/convex/_generated/api";
import { buildNotificationMessage } from "@/convex/notifications/notificationMessage";
import { notificationEventSummary } from "@/convex/notifications/notificationEventSummary";
import schema from "@/convex/schema";
import {
  insertAdmin,
  insertEvent,
  insertHelper,
  insertOrganization,
  insertRegistration,
  nextSubmissionKey,
} from "@/convex/test/huiaFixtures";
import { MAX_CHECK_IN_SESSIONS } from "@/shared/limits";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-24T09:00:00.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function setUpMultiSession() {
  const t = convexTest(schema, modules);

  const fixture = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const admin = await insertAdmin(ctx, org._id);
    const helper = await insertHelper(ctx, org._id);
    const event = await insertEvent(ctx, { orgId: org._id, status: "open" });

    return { org, admin, helper, event };
  });

  return {
    t,
    ...fixture,
    asAdmin: t.withIdentity({ subject: fixture.admin.user.subject }),
    asHelper: t.withIdentity({ subject: fixture.helper.user.subject }),
  };
}

test("session lifecycle preserves single-session check-ins, enforces limits and uniqueness, reorders, and deletes cleanly", async () => {
  const { t, event, asAdmin } = await setUpMultiSession();

  const { ticket } = await t.run(
    async (ctx) =>
      await insertRegistration(ctx, { event, name: "Ada Lovelace", email: "ada@example.com" }),
  );

  await asAdmin.mutation(api.tickets.checkInByTicketId, {
    eventId: event._id,
    ticketId: ticket._id,
  });

  const session1Id = event.activeCheckInSessionId;

  const session2Id = await asAdmin.mutation(api.events.checkInSessions.create, {
    eventId: event._id,
  });

  let current = await t.run(async (ctx) => await ctx.db.get("events", event._id));
  expect(current?.checkInSessions).toEqual([
    { id: session1Id, name: "Session 1", checkedInCount: 1 },
    { id: session2Id, name: "Session 2", checkedInCount: 0 },
  ]);
  expect(current?.activeCheckInSessionId).toBe(session1Id);
  expect(current?.checkedInCount).toBe(1);

  await expect(
    asAdmin.mutation(api.events.checkInSessions.create, {
      eventId: event._id,
      name: "  session 1  ",
    }),
  ).rejects.toThrow("already exists");

  await expect(
    asAdmin.mutation(api.events.checkInSessions.create, {
      eventId: event._id,
      name: "   ",
    }),
  ).rejects.toThrow("Enter a session name");

  await asAdmin.mutation(api.events.checkInSessions.rename, {
    eventId: event._id,
    sessionId: session1Id,
    name: "Day 1",
  });
  await asAdmin.mutation(api.events.checkInSessions.rename, {
    eventId: event._id,
    sessionId: session2Id,
    name: "Day 2",
  });

  await asAdmin.mutation(api.events.checkInSessions.reorder, {
    eventId: event._id,
    sessionIds: [session2Id, session1Id],
  });

  current = await t.run(async (ctx) => await ctx.db.get("events", event._id));
  expect(current?.checkInSessions.map((session) => session.name)).toEqual(["Day 2", "Day 1"]);

  await asAdmin.mutation(api.events.checkInSessions.setActive, {
    eventId: event._id,
    sessionId: session2Id,
  });

  await asAdmin.mutation(api.events.checkInSessions.remove, {
    eventId: event._id,
    sessionId: session2Id,
    expectedCheckedInCount: 0,
  });

  current = await t.run(async (ctx) => await ctx.db.get("events", event._id));
  expect(current?.checkInSessions).toEqual([{ id: session1Id, name: "Day 1", checkedInCount: 1 }]);
  expect(current?.activeCheckInSessionId).toBe(session1Id);
  expect(current?.checkedInCount).toBe(1);

  await expect(
    asAdmin.mutation(api.events.checkInSessions.remove, {
      eventId: event._id,
      sessionId: session1Id,
      expectedCheckedInCount: 1,
    }),
  ).rejects.toThrow("Cannot delete the only check-in session");

  for (let index = 2; index <= MAX_CHECK_IN_SESSIONS; index += 1) {
    await asAdmin.mutation(api.events.checkInSessions.create, { eventId: event._id });
  }

  await expect(
    asAdmin.mutation(api.events.checkInSessions.create, { eventId: event._id }),
  ).rejects.toThrow(`at most ${MAX_CHECK_IN_SESSIONS}`);
});

test("deleting a session with recorded check-ins purges them and preserves check-ins on other sessions", async () => {
  const { t, event, asAdmin } = await setUpMultiSession();

  const session1Id = event.activeCheckInSessionId;

  const session2Id = await asAdmin.mutation(api.events.checkInSessions.create, {
    eventId: event._id,
    name: "Session 2",
  });

  const { both, onlySecond } = await t.run(async (ctx) => ({
    both: await insertRegistration(ctx, { event, name: "Both Sessions" }),
    onlySecond: await insertRegistration(ctx, { event, name: "Only Second" }),
  }));

  await asAdmin.mutation(api.tickets.checkInByTicketId, {
    eventId: event._id,
    ticketId: both.ticket._id,
  });
  await asAdmin.mutation(api.events.checkInSessions.setActive, {
    eventId: event._id,
    sessionId: session2Id,
  });
  await asAdmin.mutation(api.tickets.checkInByTicketId, {
    eventId: event._id,
    ticketId: both.ticket._id,
  });
  await asAdmin.mutation(api.tickets.checkInByTicketId, {
    eventId: event._id,
    ticketId: onlySecond.ticket._id,
  });

  const updatedEvent = await t.run(async (ctx) => await ctx.db.get("events", event._id));
  expect(updatedEvent?.checkedInCount).toBe(2);
  expect(updatedEvent?.checkInSessions).toEqual([
    { id: session1Id, name: "Session 1", checkedInCount: 1 },
    { id: session2Id, name: "Session 2", checkedInCount: 2 },
  ]);

  await expect(
    asAdmin.mutation(api.events.checkInSessions.remove, {
      eventId: event._id,
      sessionId: session2Id,
      expectedCheckedInCount: 0,
    }),
  ).rejects.toThrow("Check-in count changed (2 recorded)");

  await expect(
    asAdmin.mutation(api.events.checkInSessions.remove, {
      eventId: event._id,
      sessionId: session2Id,
      expectedCheckedInCount: 1,
    }),
  ).rejects.toThrow("Check-in count changed (2 recorded)");

  await asAdmin.mutation(api.events.checkInSessions.remove, {
    eventId: event._id,
    sessionId: session2Id,
    expectedCheckedInCount: 2,
  });

  const state = await t.run(async (ctx) => ({
    event: await ctx.db.get("events", event._id),
    bothTicket: await ctx.db.get("tickets", both.ticket._id),
    onlySecondTicket: await ctx.db.get("tickets", onlySecond.ticket._id),
  }));

  expect(state.event?.checkedInCount).toBe(1);
  expect(state.event?.activeCheckInSessionId).toBe(session1Id);
  expect(state.bothTicket?.hasCheckIn).toBe(true);
  expect(Object.keys(state.bothTicket?.checkIns ?? {})).toEqual([session1Id]);
  expect(state.onlySecondTicket?.hasCheckIn).toBe(false);
  expect(state.onlySecondTicket?.checkIns).toEqual({});
});

test("deleting a session with over 200 checked-in tickets stays pending until cleanup finishes and preserves concurrent invariants", async () => {
  const { t, event, admin, asAdmin } = await setUpMultiSession();
  const session1Id = event.activeCheckInSessionId;

  const session2Id = await asAdmin.mutation(api.events.checkInSessions.create, {
    eventId: event._id,
    name: "Session 2",
  });

  await asAdmin.mutation(api.events.checkInSessions.setActive, {
    eventId: event._id,
    sessionId: session2Id,
  });

  const seeded = await t.run(async (ctx) => {
    const records = [];

    for (let index = 0; index < 210; index += 1) {
      const created = await insertRegistration(ctx, { event, name: `P${index}` });

      await ctx.db.patch("tickets", created.ticket._id, {
        checkIns: { [session2Id]: { at: 1000 + index, by: admin.membership._id } },
        hasCheckIn: true,
      });
      records.push(created);
    }

    await ctx.db.patch("events", event._id, {
      checkedInCount: 210,
      checkInSessions: [
        { id: session1Id, name: "Session 1", checkedInCount: 0 },
        { id: session2Id, name: "Session 2", checkedInCount: 210 },
      ],
    });

    return records;
  });

  await asAdmin.mutation(api.events.checkInSessions.remove, {
    eventId: event._id,
    sessionId: session2Id,
    expectedCheckedInCount: 210,
  });

  const midPurge = await t.run(async (ctx) => await ctx.db.get("events", event._id));
  expect(midPurge?.activeCheckInSessionId).toBe(session1Id);
  expect(midPurge?.checkInSessions).toHaveLength(2);
  expect(midPurge?.checkInSessions[1]?.deletingAt).toBeDefined();
  expect(midPurge?.checkInSessions[1]?.checkedInCount).toBe(10);
  expect(midPurge?.checkedInCount).toBe(10);

  await expect(
    asAdmin.mutation(api.events.checkInSessions.setActive, {
      eventId: event._id,
      sessionId: session2Id,
    }),
  ).rejects.toThrow("being deleted");

  const unpurged = seeded[208];
  const deletedWhilePending = seeded[209];

  if (!unpurged || !deletedWhilePending) throw new Error("Missing seeded records");

  await asAdmin.mutation(api.tickets.checkInByTicketId, {
    eventId: event._id,
    ticketId: unpurged.ticket._id,
  });
  await asAdmin.mutation(api.registrations.remove, {
    registrationId: deletedWhilePending.registration._id,
  });

  await t.finishAllScheduledFunctions(vi.runAllTimers);

  const after = await t.run(async (ctx) => ({
    event: await ctx.db.get("events", event._id),
    remainingCheckedIn: await ctx.db
      .query("tickets")
      .withIndex("by_event_and_has_check_in", (q) =>
        q.eq("eventId", event._id).eq("hasCheckIn", true),
      )
      .take(10),
  }));

  expect(after.event?.checkInSessions).toEqual([
    { id: session1Id, name: "Session 1", checkedInCount: 1 },
  ]);
  expect(after.event?.checkedInCount).toBe(1);
  expect(after.remainingCheckedIn.map((row) => row._id)).toEqual([unpurged.ticket._id]);
  expect(Object.keys(after.remainingCheckedIn[0]?.checkIns ?? {})).toEqual([session1Id]);
});

test("duplicating an event copies sessions with 0 check-ins and activates the first session", async () => {
  const { t, event, asAdmin } = await setUpMultiSession();

  const session2Id = await asAdmin.mutation(api.events.checkInSessions.create, {
    eventId: event._id,
    name: "Afternoon",
  });

  await asAdmin.mutation(api.events.checkInSessions.rename, {
    eventId: event._id,
    sessionId: event.activeCheckInSessionId,
    name: "Morning",
  });

  await asAdmin.mutation(api.events.checkInSessions.setActive, {
    eventId: event._id,
    sessionId: session2Id,
  });

  const { ticket } = await t.run(async (ctx) => await insertRegistration(ctx, { event }));

  await asAdmin.mutation(api.tickets.checkInByTicketId, {
    eventId: event._id,
    ticketId: ticket._id,
  });

  const copyId = await asAdmin.mutation(api.events.edit.duplicate, {
    eventId: event._id,
    name: "Duplicated Event",
  });

  const copy = await t.run(async (ctx) => await ctx.db.get("events", copyId));

  expect(
    copy?.checkInSessions.map(({ name, checkedInCount }) => ({ name, checkedInCount })),
  ).toEqual([
    { name: "Morning", checkedInCount: 0 },
    { name: "Afternoon", checkedInCount: 0 },
  ]);
  expect(copy?.activeCheckInSessionId).toBe(copy?.checkInSessions[0]?.id);
  expect(copy?.checkedInCount).toBe(0);
});

test("helpers cannot manage or switch sessions, but can scan and undo in the active session", async () => {
  const { t, event, asAdmin, asHelper } = await setUpMultiSession();
  const session1Id = event.activeCheckInSessionId;

  const session2Id = await asAdmin.mutation(api.events.checkInSessions.create, {
    eventId: event._id,
    name: "Session 2",
  });

  const { ticket } = await t.run(async (ctx) => await insertRegistration(ctx, { event }));

  await expect(
    asHelper.mutation(api.events.checkInSessions.create, { eventId: event._id, name: "S3" }),
  ).rejects.toThrow("permission");
  await expect(
    asHelper.mutation(api.events.checkInSessions.rename, {
      eventId: event._id,
      sessionId: session1Id,
      name: "Renamed",
    }),
  ).rejects.toThrow("permission");
  await expect(
    asHelper.mutation(api.events.checkInSessions.reorder, {
      eventId: event._id,
      sessionIds: [session2Id, session1Id],
    }),
  ).rejects.toThrow("permission");
  await expect(
    asHelper.mutation(api.events.checkInSessions.setActive, {
      eventId: event._id,
      sessionId: session2Id,
    }),
  ).rejects.toThrow("permission");
  await expect(
    asHelper.mutation(api.events.checkInSessions.remove, {
      eventId: event._id,
      sessionId: session2Id,
      expectedCheckedInCount: 0,
    }),
  ).rejects.toThrow("permission");

  const qr1 = await t.action(api.ticketActions.issueRollingQrPayload, {
    accessToken: ticket.accessToken,
  });

  expect(qr1.payload).toBeTruthy();

  const firstScan = await asHelper.mutation(api.tickets.checkInWithRollingQr, {
    eventId: event._id,
    payload: qr1.payload ?? "",
  });

  expect(firstScan).toMatchObject({
    alreadyCheckedIn: false,
    sessionName: "Session 1",
    isMultiSession: true,
  });

  const rescan = await asHelper.mutation(api.tickets.checkInWithRollingQr, {
    eventId: event._id,
    payload: qr1.payload ?? "",
  });

  expect(rescan).toMatchObject({
    alreadyCheckedIn: true,
    sessionName: "Session 1",
    isMultiSession: true,
  });

  const publicAfterS1 = await t.query(api.tickets.getByAccessToken, {
    accessToken: ticket.accessToken,
  });

  expect(publicAfterS1?.checkedInAt).toBe(firstScan.checkedInAt);
  expect(JSON.stringify(publicAfterS1)).not.toContain("Session 1");
  expect(JSON.stringify(publicAfterS1)).not.toContain("Session 2");

  const blockedQr = await t.action(api.ticketActions.issueRollingQrPayload, {
    accessToken: ticket.accessToken,
  });

  expect(blockedQr.payload).toBeNull();

  await asAdmin.mutation(api.events.checkInSessions.setActive, {
    eventId: event._id,
    sessionId: session2Id,
  });

  await expect(
    asHelper.mutation(api.tickets.undoCheckIn, {
      ticketId: ticket._id,
      expectedSessionId: session1Id,
    }),
  ).rejects.toThrow(
    `The active check-in session is now "Session 2" (id ${session2Id}). Try again.`,
  );

  const publicAfterSwitch = await t.query(api.tickets.getByAccessToken, {
    accessToken: ticket.accessToken,
  });

  expect(publicAfterSwitch?.checkedInAt).toBeNull();

  const qr2 = await t.action(api.ticketActions.issueRollingQrPayload, {
    accessToken: ticket.accessToken,
  });

  expect(qr2.payload).toBeTruthy();

  await expect(
    asHelper.mutation(api.tickets.checkInWithRollingQr, {
      eventId: event._id,
      payload: qr2.payload ?? "",
      expectedSessionId: session1Id,
    }),
  ).rejects.toThrow(
    `The active check-in session is now "Session 2" (id ${session2Id}). Try again.`,
  );

  const secondScan = await asHelper.mutation(api.tickets.checkInWithRollingQr, {
    eventId: event._id,
    payload: qr2.payload ?? "",
    expectedSessionId: session2Id,
  });

  expect(secondScan).toMatchObject({
    alreadyCheckedIn: false,
    sessionName: "Session 2",
    isMultiSession: true,
  });

  const stats = await asAdmin.query(api.analytics.forEvent, { eventId: event._id });
  expect(stats).toEqual({ registrations: 1, checkedIn: 1, attendanceRate: 1 });

  await asHelper.mutation(api.tickets.undoCheckIn, {
    ticketId: ticket._id,
    expectedSessionId: session2Id,
  });

  const afterUndoS2 = await t.run(async (ctx) => ({
    event: await ctx.db.get("events", event._id),
    ticket: await ctx.db.get("tickets", ticket._id),
  }));

  expect(afterUndoS2.event?.checkedInCount).toBe(1);
  expect(afterUndoS2.event?.checkInSessions).toEqual([
    { id: session1Id, name: "Session 1", checkedInCount: 1 },
    { id: session2Id, name: "Session 2", checkedInCount: 0 },
  ]);
  expect(afterUndoS2.ticket?.hasCheckIn).toBe(true);
});

test("multi-session table filtering supports AND rules, presets, and pagination", async () => {
  const { t, event, asAdmin } = await setUpMultiSession();
  const s1 = event.activeCheckInSessionId;

  const s2 = await asAdmin.mutation(api.events.checkInSessions.create, {
    eventId: event._id,
    name: "Session 2",
  });

  const regs = await t.run(async (ctx) => ({
    none: await insertRegistration(ctx, { event, name: "None" }),
    only1: await insertRegistration(ctx, { event, name: "Only 1" }),
    only2: await insertRegistration(ctx, { event, name: "Only 2" }),
    both: await insertRegistration(ctx, { event, name: "Both" }),
  }));

  await asAdmin.mutation(api.registrations.update, {
    registrationId: regs.only1.registration._id,
    attendeeName: "Only 1",
    attendeeEmail: regs.only1.registration.attendeeEmail,
    answers: {},
    sessionCheckIns: { [s1]: true, [s2]: false },
  });
  await asAdmin.mutation(api.registrations.update, {
    registrationId: regs.only2.registration._id,
    attendeeName: "Only 2",
    attendeeEmail: regs.only2.registration.attendeeEmail,
    answers: {},
    sessionCheckIns: { [s1]: false, [s2]: true },
  });
  await asAdmin.mutation(api.registrations.update, {
    registrationId: regs.both.registration._id,
    attendeeName: "Both",
    attendeeEmail: regs.both.registration.attendeeEmail,
    answers: {},
    sessionCheckIns: { [s1]: true, [s2]: true },
  });

  const paginationOpts = { numItems: 50, cursor: null };

  const inS1NotS2 = await asAdmin.query(api.registrations.listPage, {
    eventId: event._id,
    sort: "registered",
    order: "asc",
    sessionCheckIn: { [s1]: "checked-in", [s2]: "not-checked-in" },
    paginationOpts,
  });

  expect(inS1NotS2.page.map((row) => row.attendeeName)).toEqual(["Only 1"]);
  expect(inS1NotS2.isDone).toBe(true);

  const notInS2 = await asAdmin.query(api.registrations.listPage, {
    eventId: event._id,
    sort: "registered",
    order: "asc",
    sessionCheckIn: { [s2]: "not-checked-in" },
    paginationOpts,
  });

  expect(notInS2.page.map((row) => row.attendeeName)).toEqual(["None", "Only 1"]);

  const anySession = await asAdmin.query(api.registrations.listPage, {
    eventId: event._id,
    sort: "registered",
    order: "asc",
    checkIn: "checked-in",
    paginationOpts,
  });

  expect(anySession.page.map((row) => row.attendeeName)).toEqual(["Only 1", "Only 2", "Both"]);

  const noSession = await asAdmin.query(api.registrations.listPage, {
    eventId: event._id,
    sort: "registered",
    order: "asc",
    checkIn: "not-checked-in",
    paginationOpts,
  });

  expect(noSession.page.map((row) => row.attendeeName)).toEqual(["None"]);

  const exported = await asAdmin.query(api.registrations.exportPage, {
    eventId: event._id,
    paginationOpts,
  });

  expect(
    exported.page.map((row) => ({
      name: row.attendeeName,
      checkedIn: row.checkedIn,
      sessions: row.checkedInSessionIds.toSorted(),
    })),
  ).toEqual([
    { name: "None", checkedIn: false, sessions: [] },
    { name: "Only 1", checkedIn: true, sessions: [s1] },
    { name: "Only 2", checkedIn: true, sessions: [s2] },
    { name: "Both", checkedIn: true, sessions: [s1, s2].toSorted() },
  ]);

  await asAdmin.mutation(api.registrations.remove, {
    registrationId: regs.both.registration._id,
  });

  const afterRemove = await t.run(async (ctx) => await ctx.db.get("events", event._id));
  expect(afterRemove?.checkedInCount).toBe(2);
  expect(afterRemove?.checkInSessions).toEqual([
    { id: s1, name: "Session 1", checkedInCount: 1 },
    { id: s2, name: "Session 2", checkedInCount: 1 },
  ]);

  await asAdmin.mutation(api.registrations.removeMany, {
    registrationIds: [regs.only1.registration._id, regs.only2.registration._id],
  });

  const afterRemoveMany = await t.run(async (ctx) => await ctx.db.get("events", event._id));
  expect(afterRemoveMany?.checkedInCount).toBe(0);
  expect(afterRemoveMany?.checkInSessions).toEqual([
    { id: s1, name: "Session 1", checkedInCount: 0 },
    { id: s2, name: "Session 2", checkedInCount: 0 },
  ]);
});

test("multi-session notifications and audit log include session names while single-session stays unchanged", async () => {
  const { t, event, asAdmin } = await setUpMultiSession();
  const s1 = event.activeCheckInSessionId;

  const s2 = await asAdmin.mutation(api.events.checkInSessions.create, {
    eventId: event._id,
    name: "Evening",
  });

  await asAdmin.mutation(api.events.checkInSessions.rename, {
    eventId: event._id,
    sessionId: s1,
    name: "Morning",
  });
  await asAdmin.mutation(api.events.checkInSessions.reorder, {
    eventId: event._id,
    sessionIds: [s2, s1],
  });
  await asAdmin.mutation(api.events.checkInSessions.setActive, {
    eventId: event._id,
    sessionId: s2,
  });

  const { ticket } = await t.run(
    async (ctx) => await insertRegistration(ctx, { event, name: "Tui Ngata" }),
  );

  await asAdmin.mutation(api.tickets.checkInByTicketId, {
    eventId: event._id,
    ticketId: ticket._id,
  });
  await asAdmin.mutation(api.tickets.undoCheckIn, { ticketId: ticket._id });

  const audit = await asAdmin.query(api.auditLog.listPage, {
    filters: { order: "asc" },
    paginationOpts: { numItems: 20, cursor: null },
  });

  expect(audit.page.map((entry) => entry.action)).toEqual([
    "Created check-in session",
    "Renamed check-in session",
    "Reordered check-in sessions",
    "Switched active check-in session",
    "Checked in ticket",
    "Undid check-in",
  ]);
  expect(audit.page[3]?.targets[0]?.changes).toEqual([
    { field: "Active check-in session", before: "Morning", after: "Evening" },
  ]);
  expect(audit.page[4]?.targets[0]?.changes).toEqual([
    { field: "Check-in: Evening", before: "not-checked-in", after: "checked-in" },
  ]);
  expect(audit.page[5]?.targets[0]?.changes).toEqual([
    { field: "Check-in: Evening", before: "checked-in", after: "not-checked-in" },
  ]);

  const summary = notificationEventSummary(event);

  const singleMessage = buildNotificationMessage({
    kind: "registration.checked_in",
    event: { ...summary, checkedInCount: 3 },
    person: "Tui Ngata",
  });

  expect(singleMessage.summary).toBe("checked in.");
  expect(singleMessage.fields.some((entry) => entry.label === "Session")).toBe(false);

  const multiCheckInMessage = buildNotificationMessage({
    kind: "registration.checked_in",
    event: { ...summary, checkedInCount: 3 },
    person: "Tui Ngata",
    checkInSession: { name: "Evening", checkedInCount: 2 },
  });

  expect(multiCheckInMessage.summary).toBe("checked in to Evening.");
  expect(multiCheckInMessage.fields).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ label: "Session", value: "Evening" }),
      expect.objectContaining({ label: "Checked in", value: "2" }),
    ]),
  );

  const multiUndoMessage = buildNotificationMessage({
    kind: "registration.check_in_undone",
    event: { ...summary, checkedInCount: 3 },
    person: "Tui Ngata",
    checkInSession: { name: "Evening", checkedInCount: 1 },
  });

  expect(multiUndoMessage.summary).toBe("had their check-in undone for Evening.");
  expect(multiUndoMessage.fields).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ label: "Session", value: "Evening" }),
      expect.objectContaining({ label: "Checked in", value: "1" }),
    ]),
  );
});

test("payment disputes report the earliest check-in across sessions and block undoing any session", async () => {
  const { t, org, event, asAdmin } = await setUpMultiSession();
  const s1 = event.activeCheckInSessionId;

  const s2 = await asAdmin.mutation(api.events.checkInSessions.create, {
    eventId: event._id,
    name: "Session 2",
  });

  const { registration, ticket, checkoutId } = await t.run(async (ctx) => {
    const inserted = await insertRegistration(ctx, { event, name: "Buyer" });

    const createdCheckoutId = await ctx.db.insert("checkoutSessions", {
      eventId: event._id,
      attendeeName: inserted.registration.attendeeName,
      attendeeEmail: inserted.registration.attendeeEmail,
      fieldValues: {},
      amountCents: 2500,
      searchText: "",
      status: "completed",
      detail: {
        kind: "completed",
        registrationId: inserted.registration._id,
        completedAt: Date.now(),
        ticketHandoffOpen: false,
      },
      stripeSessionId: "cs_multi_dispute",
      stripePaymentIntentId: "pi_multi_dispute",
      submissionKey: nextSubmissionKey(),
      stripeExpiresAt: 0,
      expiresAt: Date.now(),
      updatedAt: Date.now(),
    });

    await ctx.db.insert("notifications", {
      orgId: org._id,
      enabledEvents: ["payment.disputed"],
      connection: {
        channel: "discord",
        webhookUrl:
          "https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-",
      },
      verification: { kind: "none" },
      updatedAt: Date.now(),
    });

    return { ...inserted, checkoutId: createdCheckoutId };
  });

  await asAdmin.mutation(api.events.checkInSessions.setActive, {
    eventId: event._id,
    sessionId: s2,
  });

  const tEarly = new Date("2026-11-24T10:00:00.000Z").getTime();
  const tLate = new Date("2026-11-24T14:00:00.000Z").getTime();

  vi.setSystemTime(tEarly);
  await asAdmin.mutation(api.tickets.checkInByTicketId, {
    eventId: event._id,
    ticketId: ticket._id,
  });

  await asAdmin.mutation(api.events.checkInSessions.setActive, {
    eventId: event._id,
    sessionId: s1,
  });

  vi.setSystemTime(tLate);
  await asAdmin.mutation(api.tickets.checkInByTicketId, {
    eventId: event._id,
    ticketId: ticket._id,
  });

  const deliveredBodies: string[] = [];

  vi.stubGlobal(
    "fetch",
    async (_input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const body = init?.body ? await new Response(init.body).text() : "";
      deliveredBodies.push(body);

      return new Response(null, { status: 204 });
    },
  );

  const tDispute = new Date("2026-11-24T16:00:00.000Z").getTime();
  vi.setSystemTime(tDispute);

  await t.mutation(internal.checkouts.disputes.recordDispute, {
    stripeDisputeId: "dp_multi",
    stripePaymentIntentId: "pi_multi_dispute",
    checkoutId,
    status: "needs_response",
    amountCents: 2500,
  });

  await t.finishAllScheduledFunctions(vi.runAllTimers);

  expect(deliveredBodies.some((body) => body.includes(new Date(tEarly).toISOString()))).toBe(true);
  expect(deliveredBodies.some((body) => body.includes(new Date(tLate).toISOString()))).toBe(false);

  await expect(asAdmin.mutation(api.tickets.undoCheckIn, { ticketId: ticket._id })).rejects.toThrow(
    "Cannot undo check-in",
  );

  await expect(
    asAdmin.mutation(api.registrations.update, {
      registrationId: registration._id,
      attendeeName: registration.attendeeName,
      attendeeEmail: registration.attendeeEmail,
      answers: {},
      sessionCheckIns: { [s1]: true, [s2]: false },
    }),
  ).rejects.toThrow("Cannot undo check-in");

  deliveredBodies.length = 0;
  await asAdmin.mutation(api.events.checkInSessions.remove, {
    eventId: event._id,
    sessionId: s2,
    expectedCheckedInCount: 1,
  });
  await t.finishAllScheduledFunctions(vi.runAllTimers);

  await t.mutation(internal.checkouts.disputes.recordDispute, {
    stripeDisputeId: "dp_multi",
    stripePaymentIntentId: "pi_multi_dispute",
    checkoutId,
    status: "under_review",
    amountCents: 2500,
  });
  await t.finishAllScheduledFunctions(vi.runAllTimers);

  expect(deliveredBodies.some((body) => body.includes(new Date(tEarly).toISOString()))).toBe(true);
});

test("editing participant details without sessionCheckIns preserves concurrent door check-ins, and toggling sessions audits each session", async () => {
  const { t, event, asAdmin, asHelper } = await setUpMultiSession();
  const s1 = event.activeCheckInSessionId;

  const s2 = await asAdmin.mutation(api.events.checkInSessions.create, {
    eventId: event._id,
    name: "Day 2",
  });

  const { registration, ticket } = await t.run(
    async (ctx) => await insertRegistration(ctx, { event, name: "Hana Rangi" }),
  );

  await asAdmin.mutation(api.events.checkInSessions.setActive, {
    eventId: event._id,
    sessionId: s2,
  });

  await asHelper.mutation(api.tickets.checkInByTicketId, {
    eventId: event._id,
    ticketId: ticket._id,
    expectedSessionId: s2,
  });

  await asAdmin.mutation(api.registrations.update, {
    registrationId: registration._id,
    attendeeName: "Hana Rangi-Smith",
    attendeeEmail: registration.attendeeEmail,
    answers: {},
  });

  const afterDetailsEdit = await t.run(async (ctx) => ({
    event: await ctx.db.get("events", event._id),
    ticket: await ctx.db.get("tickets", ticket._id),
  }));

  expect(Object.keys(afterDetailsEdit.ticket?.checkIns ?? {})).toEqual([s2]);
  expect(afterDetailsEdit.event?.checkedInCount).toBe(1);

  await asAdmin.mutation(api.registrations.update, {
    registrationId: registration._id,
    attendeeName: "Hana Rangi-Smith",
    attendeeEmail: registration.attendeeEmail,
    answers: {},
    sessionCheckIns: { [s1]: true, [s2]: false },
  });

  const afterToggle = await t.run(async (ctx) => ({
    event: await ctx.db.get("events", event._id),
    ticket: await ctx.db.get("tickets", ticket._id),
  }));

  expect(Object.keys(afterToggle.ticket?.checkIns ?? {})).toEqual([s1]);
  expect(afterToggle.event?.checkedInCount).toBe(1);
  expect(afterToggle.event?.checkInSessions).toEqual([
    { id: s1, name: "Session 1", checkedInCount: 1 },
    { id: s2, name: "Day 2", checkedInCount: 0 },
  ]);

  const audit = await asAdmin.query(api.auditLog.listPage, {
    filters: { order: "desc" },
    paginationOpts: { numItems: 5, cursor: null },
  });

  const updateChanges = audit.page[0]?.targets.flatMap((target) => target.changes) ?? [];

  expect(updateChanges).toEqual(
    expect.arrayContaining([
      { field: "Check-in: Session 1", before: "not-checked-in", after: "checked-in" },
      { field: "Check-in: Day 2", before: "checked-in", after: "not-checked-in" },
    ]),
  );
});

test("sparse session filters return nonterminal empty pages and reach later matches via continueCursor", async () => {
  const { t, event, admin, asAdmin } = await setUpMultiSession();
  const s1 = event.activeCheckInSessionId;

  const s2 = await asAdmin.mutation(api.events.checkInSessions.create, {
    eventId: event._id,
    name: "Session 2",
  });

  await t.run(async (ctx) => {
    for (let index = 0; index < 6; index += 1) {
      const { ticket } = await insertRegistration(ctx, { event, name: `Row ${index}` });

      await ctx.db.patch("tickets", ticket._id, {
        checkIns:
          index === 5
            ? { [s2]: { at: 2000, by: admin.membership._id } }
            : { [s1]: { at: 1000 + index, by: admin.membership._id } },
        hasCheckIn: true,
      });
    }
  });

  const seen: string[] = [];
  let cursor: string | null = null;
  let emptyNonTerminalPages = 0;

  for (let page = 0; page < 10; page += 1) {
    const result: FunctionReturnType<typeof api.registrations.listPage> = await asAdmin.query(
      api.registrations.listPage,
      {
        eventId: event._id,
        sort: "registered",
        order: "asc",
        sessionCheckIn: { [s2]: "checked-in" },
        paginationOpts: { numItems: 2, cursor, maximumRowsRead: 2 },
      },
    );

    if (result.page.length === 0 && !result.isDone) emptyNonTerminalPages += 1;

    seen.push(...result.page.map((row) => row.attendeeName));

    if (result.isDone) break;
    cursor = result.continueCursor;
  }

  expect(emptyNonTerminalPages).toBeGreaterThanOrEqual(2);
  expect(seen).toEqual(["Row 5"]);
});

test("listPage restarts pagination cleanly when a filtered session is deleted mid-pagination", async () => {
  const { t, event, asAdmin } = await setUpMultiSession();

  const s2 = await asAdmin.mutation(api.events.checkInSessions.create, {
    eventId: event._id,
    name: "Session 2",
  });

  await t.run(async (ctx) => {
    for (let index = 0; index < 3; index += 1) {
      await insertRegistration(ctx, { event, name: `Attendee ${index}` });
    }
  });

  const firstPage = await asAdmin.query(api.registrations.listPage, {
    eventId: event._id,
    sort: "registered",
    order: "asc",
    sessionCheckIn: { [s2]: "not-checked-in" },
    paginationOpts: { numItems: 2, cursor: null },
  });

  expect(firstPage.isDone).toBe(false);

  await asAdmin.mutation(api.events.checkInSessions.remove, {
    eventId: event._id,
    sessionId: s2,
    expectedCheckedInCount: 0,
  });

  const recovered = await asAdmin.query(api.registrations.listPage, {
    eventId: event._id,
    sort: "registered",
    order: "asc",
    sessionCheckIn: { [s2]: "not-checked-in" },
    paginationOpts: { numItems: 2, cursor: firstPage.continueCursor },
  });

  expect(recovered.page.map((row) => row.attendeeName)).toEqual(["Attendee 0", "Attendee 1"]);
  expect(recovered.isDone).toBe(false);

  const finalPage = await asAdmin.query(api.registrations.listPage, {
    eventId: event._id,
    sort: "registered",
    order: "asc",
    sessionCheckIn: { [s2]: "not-checked-in" },
    paginationOpts: { numItems: 2, cursor: recovered.continueCursor },
  });

  expect(finalPage.page.map((row) => row.attendeeName)).toEqual(["Attendee 2"]);
  expect(finalPage.isDone).toBe(true);

  const flippedOrder = await asAdmin.query(api.registrations.listPage, {
    eventId: event._id,
    sort: "registered",
    order: "desc",
    paginationOpts: { numItems: 2, cursor: recovered.continueCursor },
  });

  expect(flippedOrder.page.map((row) => row.attendeeName)).toEqual(["Attendee 2", "Attendee 1"]);

  await expect(
    asAdmin.query(api.registrations.listPage, {
      eventId: event._id,
      sort: "registered",
      order: "asc",
      paginationOpts: { numItems: 5, cursor: null, endCursor: recovered.continueCursor },
    }),
  ).rejects.toThrow("Cursor ranges are not supported");
});

test("sparse session filters omit split metadata and advance cleanly across read limits without gaps or duplicates", async () => {
  const { t, event, admin, asAdmin } = await setUpMultiSession();
  const s1 = event.activeCheckInSessionId;

  const s2 = await asAdmin.mutation(api.events.checkInSessions.create, {
    eventId: event._id,
    name: "Session 2",
  });

  await t.run(async (ctx) => {
    for (let index = 0; index < 8; index += 1) {
      const { ticket } = await insertRegistration(ctx, { event, name: `Sparse ${index}` });

      const checkIns: Doc<"tickets">["checkIns"] = {
        [s1]: { at: 1000 + index, by: admin.membership._id },
      };

      if (index === 0 || index === 3 || index === 7) {
        checkIns[s2] = { at: 2000 + index, by: admin.membership._id };
      }

      await ctx.db.patch("tickets", ticket._id, { checkIns, hasCheckIn: true });
    }
  });

  const collected: string[] = [];
  let cursor: string | null = null;

  for (let step = 0; step < 10; step += 1) {
    const page: FunctionReturnType<typeof api.registrations.listPage> = await asAdmin.query(
      api.registrations.listPage,
      {
        eventId: event._id,
        sort: "registered",
        order: "asc",
        sessionCheckIn: { [s2]: "checked-in" },
        paginationOpts: { numItems: 10, cursor, maximumRowsRead: 3 },
      },
    );

    expect(page.pageStatus).toBeUndefined();
    expect(page.splitCursor).toBeUndefined();
    collected.push(...page.page.map((row) => row.attendeeName));

    if (page.isDone) break;
    cursor = page.continueCursor;
  }

  expect(collected).toEqual(["Sparse 0", "Sparse 3", "Sparse 7"]);
});

function longSessionName(prefix: string): string {
  return `${prefix} ${"x".repeat(72)}`;
}

test("audit log still records renaming and deleting sessions beyond 300 characters of session names", async () => {
  const { event, asAdmin } = await setUpMultiSession();

  await asAdmin.mutation(api.events.checkInSessions.rename, {
    eventId: event._id,
    sessionId: event.activeCheckInSessionId,
    name: longSessionName("Alpha"),
  });

  const s2 = await asAdmin.mutation(api.events.checkInSessions.create, {
    eventId: event._id,
    name: longSessionName("Bravo"),
  });

  await asAdmin.mutation(api.events.checkInSessions.create, {
    eventId: event._id,
    name: longSessionName("Charlie"),
  });
  await asAdmin.mutation(api.events.checkInSessions.create, {
    eventId: event._id,
    name: longSessionName("Delta"),
  });

  const s5 = await asAdmin.mutation(api.events.checkInSessions.create, {
    eventId: event._id,
    name: longSessionName("Echo"),
  });

  const renamedFifth = longSessionName("Foxtrot");

  await asAdmin.mutation(api.events.checkInSessions.rename, {
    eventId: event._id,
    sessionId: s5,
    name: renamedFifth,
  });
  await asAdmin.mutation(api.events.checkInSessions.remove, {
    eventId: event._id,
    sessionId: s5,
    expectedCheckedInCount: 0,
  });

  const audit = await asAdmin.query(api.auditLog.listPage, {
    filters: { order: "desc" },
    paginationOpts: { numItems: 5, cursor: null },
  });

  expect(audit.page[0]?.action).toBe("Deleted check-in session");
  expect(audit.page[0]?.targets[0]?.changes[0]).toMatchObject({
    field: "Check-in sessions",
    before: `Removed ${renamedFifth}`,
  });
  expect(audit.page[1]?.action).toBe("Renamed check-in session");
  expect(audit.page[1]?.targets[0]?.changes[0]).toMatchObject({
    field: "Check-in sessions",
    before: longSessionName("Echo"),
    after: renamedFifth,
  });

  expect(s2).toBeTruthy();
});
