/// <reference types="vite/client" />
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { expect, test } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
import schema from "@/convex/schema";
import {
  insertAdmin,
  insertEvent,
  insertHelper,
  insertOrganization,
  insertPaymentDispute,
  insertRegistration,
} from "@/convex/test/huiaFixtures.testHelper";
import { generateTotp } from "@/convex/lib/totp";
import { rollingTicketPayload } from "@/shared/rolling-ticket-payload";
import { itemAt } from "@/shared/item-at-test-helper";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

async function setUpHelperScenario() {
  const t = convexTest(schema, modules);

  const seeded = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const admin = await insertAdmin(ctx, org._id);
    const helper = await insertHelper(ctx, org._id);
    const publicEvent = await insertEvent(ctx, { orgId: org._id, status: "open" });
    const closedEvent = await insertEvent(ctx, { orgId: org._id, status: "closed" });
    const draftEvent = await insertEvent(ctx, { orgId: org._id, status: "draft" });
    await ctx.db.patch("events", draftEvent._id, { previewToken: "secret-draft-token" });

    const pronounsFieldId = await ctx.db.insert("participantFields", {
      eventId: publicEvent._id,
      key: "pronouns",
      label: "Pronouns",
      type: "text",
      filledBy: "participant",
      required: false,
      order: 0,
      optionAnswerCounts: {},
      optionsRevision: 0,
      answerCount: 1,
      updatedAt: Date.now(),
    });

    const notesFieldId = await ctx.db.insert("participantFields", {
      eventId: publicEvent._id,
      key: "dietary-notes",
      label: "Dietary notes",
      type: "text",
      filledBy: "participant",
      required: false,
      order: 1,
      optionAnswerCounts: {},
      optionsRevision: 0,
      answerCount: 1,
      updatedAt: Date.now(),
    });

    const adminFieldId = await ctx.db.insert("participantFields", {
      eventId: publicEvent._id,
      key: "internal-note",
      label: "Internal note",
      type: "text",
      filledBy: "admin",
      required: false,
      order: 2,
      optionAnswerCounts: {},
      optionsRevision: 0,
      answerCount: 1,
      updatedAt: Date.now(),
    });

    const publicReg = await insertRegistration(ctx, {
      event: publicEvent,
      name: "Alice Ng",
      email: "alice@example.com",
      fieldValues: {
        [pronounsFieldId]: {
          labelSnapshot: "Pronouns",
          typeSnapshot: "text",
          value: "she/her",
        },
        [notesFieldId]: {
          labelSnapshot: "Dietary notes",
          typeSnapshot: "text",
          value: "Nut allergy",
        },
        [adminFieldId]: {
          labelSnapshot: "Internal note",
          typeSnapshot: "text",
          value: "Admin secret",
        },
      },
    });

    const draftReg = await insertRegistration(ctx, {
      event: draftEvent,
      name: "Draft Guest",
      email: "draft@example.com",
    });

    await ctx.db.insert("badgeTemplates", {
      eventId: publicEvent._id,
      paperSize: "a4",
      badge: { widthMm: 90, heightMm: 55 },
      orgLogoHeightMm: 10,
      sponsorLogoHeightMm: 8,
      showLogo: true,
      showSponsorLogos: false,
      accentEnabled: true,
      accentColorSource: "organization",
      lineGapMm: 2,
      lines: [
        {
          id: "name",
          template: "{{ name }}",
          position: "middle",
          fontFamily: "Geist",
          fontSizePt: 18,
          fontWeight: 700,
          textColor: "#18181b",
          order: 0,
        },
        {
          id: "pronouns",
          template: "{{ pronouns }}",
          position: "bottom",
          fontFamily: "Geist",
          fontSizePt: 11,
          fontWeight: 400,
          textColor: "#52525b",
          order: 1,
        },
      ],
      sponsorLogos: [],
      updatedAt: Date.now(),
    });

    return {
      org,
      admin,
      helper,
      publicEvent,
      closedEvent,
      draftEvent,
      publicReg,
      draftReg,
    };
  });

  return {
    t,
    ...seeded,
    asAdmin: t.withIdentity({ subject: seeded.admin.user.subject }),
    asHelper: t.withIdentity({ subject: seeded.helper.user.subject }),
  };
}

test("helpers only see non-draft events and never receive preview tokens", async () => {
  const { publicEvent, closedEvent, draftEvent, asAdmin, asHelper } = await setUpHelperScenario();

  const adminList = await asAdmin.query(api.events.queries.listForOrg, {});
  const helperList = await asHelper.query(api.events.queries.listForOrg, {});

  expect(adminList.rows.map((e) => e._id)).toContain(draftEvent._id);
  expect(helperList.rows.map((e) => e._id).toSorted()).toEqual(
    [publicEvent._id, closedEvent._id].toSorted(),
  );
  expect(helperList.rows.every((e) => !("previewToken" in e))).toBe(true);

  const helperWorkingSet = await asHelper.query(api.events.queries.workingSetForOrg, {});

  expect(helperWorkingSet.events.some((e) => e._id === draftEvent._id)).toBe(false);

  expect(await asHelper.query(api.events.queries.getById, { eventId: draftEvent._id })).toBeNull();
  const visible = await asHelper.query(api.events.queries.getById, { eventId: publicEvent._id });

  expect(visible?._id).toBe(publicEvent._id);
  expect(visible && "previewToken" in visible).toBe(false);
});

test("event lists return only the fields their callers use, even to admins", async () => {
  const { t, publicEvent, draftEvent, asAdmin, asHelper } = await setUpHelperScenario();

  const shown = {
    name: "Shown",
    startDate: 1,
    endDate: Date.UTC(2999, 0, 1),
    startTime: 3,
    endTime: 4,
    capacity: 40,
    registeredCount: 5,
    heldCount: 7,
  };

  const summarized = {
    publishedAt: 8,
    location: "Town hall",
    ticketPriceCents: 9,
    updatedAt: 10,
  };

  for (const event of [publicEvent, draftEvent]) {
    await asAdmin.mutation(api.waitlist.importBatch, {
      eventId: event._id,
      rows: [
        { rowNumber: 1, name: "Bea", email: "bea@example.com" },
        { rowNumber: 2, name: "Cara", email: "cara@example.com" },
      ],
    });
  }

  await t.run(async (ctx) => {
    for (const event of [publicEvent, draftEvent]) {
      await ctx.db.patch("events", event._id, {
        ...shown,
        ...summarized,
        lastDaySort: shown.endDate,
        description: { type: "doc", content: [] },
        contactEmail: "events@example.com",
        waitlistConfirmationText: "Thanks",
        latitude: 1,
        longitude: 2,
        checkedInCount: 11,
        releasedRegistrationCount: 1,
      });
    }

    await ctx.db.patch("events", draftEvent._id, { previewToken: "secret-preview" });
  });

  const tableRow = (event: typeof publicEvent) => ({
    _id: event._id,
    status: event.status,
    ...shown,
    registeredCount: shown.registeredCount + 1,
    waitlistCount: 2,
  });

  const summaryRow = (event: typeof publicEvent) => ({
    ...tableRow(event),
    ...summarized,
    _creationTime: event._creationTime,
    slug: event.slug,
    isPublic: event.isPublic,
    checkedInCount: 11,
  });

  const firstPage = { order: "desc", paginationOpts: { numItems: 10, cursor: null } } as const;
  const adminList = await asAdmin.query(api.events.queries.listForOrg, {});
  const adminWorkingSet = await asAdmin.query(api.events.queries.workingSetForOrg, {});
  const adminPage = await asAdmin.query(api.events.queries.listPage, firstPage);
  const helperList = await asHelper.query(api.events.queries.listForOrg, {});
  const helperWorkingSet = await asHelper.query(api.events.queries.workingSetForOrg, {});
  const helperPage = await asHelper.query(api.events.queries.listPage, firstPage);

  for (const event of [publicEvent, draftEvent]) {
    expect(adminList.rows.find((row) => row._id === event._id)).toStrictEqual(tableRow(event));
    expect(adminWorkingSet.events.find((row) => row._id === event._id)).toStrictEqual(
      tableRow(event),
    );
    expect(adminPage.page.find((row) => row._id === event._id)).toStrictEqual(summaryRow(event));
  }

  expect(helperList.rows.find((row) => row._id === publicEvent._id)).toStrictEqual(
    tableRow(publicEvent),
  );
  expect(helperWorkingSet.events.find((row) => row._id === publicEvent._id)).toStrictEqual(
    tableRow(publicEvent),
  );
  expect(helperPage.page.find((row) => row._id === publicEvent._id)).toStrictEqual(
    summaryRow(publicEvent),
  );
});

test("check-in manual lookup returns only name, email, active-session state, and restriction state", async () => {
  const { t, publicEvent, draftEvent, publicReg, helper, asHelper } = await setUpHelperScenario();

  await t.run(async (ctx) => {
    await ctx.db.patch("tickets", publicReg.ticket._id, {
      checkIns: {
        [publicEvent.activeCheckInSessionId]: { at: 1, by: helper.membership._id },
        s_other: { at: 2, by: helper.membership._id },
      },
      hasCheckIn: true,
    });
  });

  const matches = await asHelper.query(api.registrations.searchForCheckIn, {
    eventId: publicEvent._id,
    term: "Alice",
  });

  expect(matches).toEqual([
    {
      _id: publicReg.registration._id,
      attendeeName: "Alice Ng",
      attendeeEmail: "alice@example.com",
      ticket: {
        _id: publicReg.ticket._id,
        restriction: null,
        activeSessionCheckedIn: true,
      },
    },
  ]);

  const first = itemAt(matches, 0);

  expect("fieldValues" in first).toBe(false);
  expect(first.ticket && "accessToken" in first.ticket).toBe(false);
  expect(first.ticket && "totpSecret" in first.ticket).toBe(false);
  expect(first.ticket && "checkIns" in first.ticket).toBe(false);

  await t.run(async (ctx) => {
    await ctx.db.patch("events", publicEvent._id, {
      checkInSessions: [...publicEvent.checkInSessions, { id: "s_other", name: "Other session" }],
      activeCheckInSessionId: "s_other",
    });
    await ctx.db.patch("tickets", publicReg.ticket._id, {
      checkIns: {
        [publicEvent.activeCheckInSessionId]: { at: 1, by: helper.membership._id },
      },
    });
  });

  const inactiveMatches = await asHelper.query(api.registrations.searchForCheckIn, {
    eventId: publicEvent._id,
    term: "Alice",
  });

  expect(inactiveMatches[0]?.ticket?.activeSessionCheckedIn).toBe(false);

  await expect(
    asHelper.query(api.registrations.searchForCheckIn, {
      eventId: draftEvent._id,
      term: "Draft",
    }),
  ).rejects.toThrow("Event not found");
});

test("helpers can ask which check-ins were never recorded, learning names only for tickets of an event they can see", async () => {
  const { publicEvent, draftEvent, publicReg, draftReg, asHelper } = await setUpHelperScenario();
  const ticketId: string = publicReg.ticket._id;
  const sessionId = publicEvent.activeCheckInSessionId;

  await asHelper.mutation(api.tickets.checkInByTicketId, {
    eventId: publicEvent._id,
    ticketId: publicReg.ticket._id,
  });

  await expect(
    asHelper.query(api.registrations.missingCheckIns, {
      eventId: publicEvent._id,
      checkIns: [
        { ticketId, sessionId },
        { ticketId, sessionId: "s_other" },
        { ticketId: draftReg.ticket._id, sessionId },
        { ticketId: "not-a-ticket", sessionId },
      ],
    }),
  ).resolves.toEqual([
    { ticketId, sessionId: "s_other", attendeeName: "Alice Ng" },
    { ticketId: draftReg.ticket._id, sessionId, attendeeName: null },
    { ticketId: "not-a-ticket", sessionId, attendeeName: null },
  ]);

  await expect(
    asHelper.query(api.registrations.missingCheckIns, { eventId: draftEvent._id, checkIns: [] }),
  ).rejects.toThrow("Event not found");
});

test("helpers can check in by QR or ticket ID and undo check-in on non-draft events, attributed to their membership", async () => {
  const { t, helper, publicEvent, draftEvent, publicReg, draftReg, asHelper } =
    await setUpHelperScenario();

  const otp = await generateTotp(publicReg.ticket.totpSecret, Date.now());
  const payload = rollingTicketPayload(publicReg.ticket._id, otp);

  const qrResult = await asHelper.mutation(api.tickets.checkInWithRollingQr, {
    eventId: publicEvent._id,
    payload,
  });

  expect(qrResult.alreadyCheckedIn).toBe(false);

  const afterQr = await t.run(async (ctx) => await ctx.db.get("tickets", publicReg.ticket._id));

  expect(afterQr?.hasCheckIn).toBe(true);
  expect(afterQr?.checkIns[publicEvent.activeCheckInSessionId]).toMatchObject({
    by: helper.membership._id,
  });

  await asHelper.mutation(api.tickets.undoCheckIn, { ticketId: publicReg.ticket._id });

  const afterUndo = await t.run(async (ctx) => await ctx.db.get("tickets", publicReg.ticket._id));

  expect(afterUndo?.hasCheckIn).toBe(false);
  expect(afterUndo?.checkIns).toEqual({});

  const manualResult = await asHelper.mutation(api.tickets.checkInByTicketId, {
    eventId: publicEvent._id,
    ticketId: publicReg.ticket._id,
  });

  expect(manualResult.alreadyCheckedIn).toBe(false);

  const draftOtp = await generateTotp(draftReg.ticket.totpSecret, Date.now());

  await expect(
    asHelper.mutation(api.tickets.checkInWithRollingQr, {
      eventId: draftEvent._id,
      payload: rollingTicketPayload(draftReg.ticket._id, draftOtp),
    }),
  ).rejects.toThrow("Event not found");

  await expect(
    asHelper.mutation(api.tickets.checkInByTicketId, {
      eventId: draftEvent._id,
      ticketId: draftReg.ticket._id,
    }),
  ).rejects.toThrow("Event not found");

  await expect(
    asHelper.mutation(api.tickets.undoCheckIn, { ticketId: draftReg.ticket._id }),
  ).rejects.toThrow("Event not found");
});

test("door badge reprint returns only template-referenced participant fields and blocks restricted tickets and drafts", async () => {
  const { t, publicEvent, draftEvent, publicReg, draftReg, asHelper } = await setUpHelperScenario();

  const badge = await asHelper.query(api.badges.getBadgeForCheckIn, {
    eventId: publicEvent._id,
    registrationId: publicReg.registration._id,
  });

  expect(badge.participant).toEqual({
    id: publicReg.registration._id,
    name: "Alice Ng",
    email: "alice@example.com",
    answersByKey: {
      pronouns: "she/her",
    },
  });
  expect(badge.participant.answersByKey["dietary-notes"]).toBeUndefined();
  expect(badge.participant.answersByKey["internal-note"]).toBeUndefined();
  expect(badge.template?.lines).toHaveLength(2);

  await expect(
    asHelper.query(api.badges.getBadgeForCheckIn, {
      eventId: draftEvent._id,
      registrationId: draftReg.registration._id,
    }),
  ).rejects.toThrow("Event not found");

  await t.run(async (ctx) => {
    const { _id: disputeId } = await insertPaymentDispute(ctx);

    await ctx.db.patch("tickets", publicReg.ticket._id, {
      restriction: { kind: "suspended", disputeId },
    });
  });

  await expect(
    asHelper.query(api.badges.getBadgeForCheckIn, {
      eventId: publicEvent._id,
      registrationId: publicReg.registration._id,
    }),
  ).rejects.toThrow("Badge cannot be printed for this ticket");
});
