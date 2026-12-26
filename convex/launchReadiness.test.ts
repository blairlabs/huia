/// <reference types="vite/client" />
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { expect, test, vi } from "vite-plus/test";
import { api, internal } from "@/convex/_generated/api";
import schema from "@/convex/schema";
import {
  insertAdmin,
  insertEvent,
  insertOrganization,
  insertRegistration,
  eventCheckInCounts,
  eventWithCounts,
} from "@/convex/test/huiaFixtures.testHelper";
import { TABLE_PAGE_SIZE } from "@/shared/table-page";
import { itemAt } from "@/shared/item-at-test-helper";

const firstPage = {
  sort: "registered",
  order: "desc",
  paginationOpts: { numItems: TABLE_PAGE_SIZE, cursor: null },
} as const;

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

async function setUpAccess() {
  const t = convexTest(schema, modules);

  const seeded = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const event = await insertEvent(ctx, { orgId: org._id });
    const admin = await insertAdmin(ctx, org._id);
    const revoked = await insertAdmin(ctx, org._id);
    await ctx.db.patch("memberships", revoked.membership._id, { status: "inactive" });
    const otherOrg = await insertOrganization(ctx);
    const outsider = await insertAdmin(ctx, otherOrg._id);
    const { registration, ticket } = await insertRegistration(ctx, { event });

    return { event, admin, revoked, outsider, registration, ticket };
  });

  return { t, ...seeded };
}

test.each(["anonymous", "unrecognised", "revoked", "other-organisation"] as const)(
  "%s cannot read participant data or change check-in state",
  async (caller) => {
    const { t, event, revoked, outsider, registration, ticket } = await setUpAccess();

    const subjects = {
      unrecognised: "unrecognised-user",
      revoked: revoked.user.subject,
      "other-organisation": outsider.user.subject,
    };

    const client = caller === "anonymous" ? t : t.withIdentity({ subject: subjects[caller] });

    for (const denied of [
      () => client.query(api.registrations.listPage, { eventId: event._id, ...firstPage }),
      () =>
        client.query(api.registrations.listPage, {
          eventId: event._id,
          ...firstPage,
          checkIn: "checked-in",
        }),
      () =>
        client.query(api.registrations.searchPage, {
          eventId: event._id,
          term: "Test",
          paginationOpts: firstPage.paginationOpts,
        }),
      () => client.query(api.registrations.searchForEvent, { eventId: event._id, term: "Test" }),
      () =>
        client.query(api.waitlist.listPage, {
          eventId: event._id,
          sort: "joined",
          order: "desc",
          paginationOpts: firstPage.paginationOpts,
        }),
      () =>
        client.query(api.waitlist.searchPage, {
          eventId: event._id,
          term: "Test",
          paginationOpts: firstPage.paginationOpts,
        }),
    ]) {
      await expect(denied()).rejects.toThrow("You do not have access to this organisation");
    }

    await expect(
      client.query(api.registrations.exportPage, {
        eventId: event._id,
        paginationOpts: { numItems: 200, cursor: null },
      }),
    ).rejects.toThrow("You do not have access to this organisation");
    await expect(
      client.query(api.communications.campaigns.listForEvent, { eventId: event._id }),
    ).rejects.toThrow("You do not have access to this organisation");
    await expect(
      client.mutation(api.tickets.checkInByTicketId, {
        eventId: event._id,
        ticketId: ticket._id,
      }),
    ).rejects.toThrow("You do not have access to this organisation");
    await expect(
      client.mutation(api.registrations.removeMany, { registrationIds: [registration._id] }),
    ).rejects.toThrow("You do not have access to this organisation");

    const remaining = await t.run(async (ctx) => ({
      registration: await ctx.db.get("registrations", registration._id),
      ticket: await ctx.db.get("tickets", ticket._id),
      event: await eventWithCounts(ctx, event._id),
      counts: await eventCheckInCounts(ctx, event._id),
    }));

    expect(remaining.registration).not.toBeNull();
    expect(remaining.ticket?.hasCheckIn).toBe(false);
    expect(remaining.ticket?.checkIns).toEqual({});
    expect(remaining.event?.registeredCount).toBe(1);
    expect(remaining.counts.checkedInCount).toBe(0);
  },
);

test("revoking an organiser blocks their next request without changing their identity", async () => {
  const { t, event, admin, ticket } = await setUpAccess();
  const client = t.withIdentity({ subject: admin.user.subject });

  await expect(
    client.query(api.registrations.listPage, { eventId: event._id, ...firstPage }),
  ).resolves.toMatchObject({ page: [expect.anything()] });
  await t.run(async (ctx) => {
    await ctx.db.patch("memberships", admin.membership._id, { status: "inactive" });
  });
  await expect(
    client.query(api.registrations.listPage, { eventId: event._id, ...firstPage }),
  ).rejects.toThrow("You do not have access to this organisation");
  await expect(
    client.mutation(api.tickets.checkInByTicketId, { eventId: event._id, ticketId: ticket._id }),
  ).rejects.toThrow("You do not have access to this organisation");
});

test("several organisers can list and check in a multi-page event without losing ticket state", async () => {
  const t = convexTest(schema, modules);
  const participantCount = TABLE_PAGE_SIZE + 1;

  const { event, organisers, participants } = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const seededEvent = await insertEvent(ctx, { orgId: org._id, capacity: participantCount });
    const admins = [];
    const registrations = [];

    for (let index = 0; index < 3; index += 1) {
      admins.push(await insertAdmin(ctx, org._id));
    }

    for (let index = 0; index < participantCount; index += 1) {
      registrations.push(await insertRegistration(ctx, { event: seededEvent }));
    }

    return { event: seededEvent, organisers: admins, participants: registrations };
  });

  for (const organiser of organisers) {
    const { page, isDone } = await t
      .withIdentity({ subject: organiser.user.subject })
      .query(api.registrations.listPage, { eventId: event._id, ...firstPage });

    expect(isDone).toBe(false);
    expect(page).toHaveLength(TABLE_PAGE_SIZE);
    expect(page.every((row) => row.ticket?.registrationId === row._id)).toBe(true);
  }

  for (const [index, participant] of participants.entries()) {
    const organiser = itemAt(organisers, index % organisers.length);
    const client = t.withIdentity({ subject: organiser.user.subject });
    const args = { eventId: event._id, ticketId: participant.ticket._id };

    await expect(client.mutation(api.tickets.checkInByTicketId, args)).resolves.toMatchObject({
      alreadyCheckedIn: false,
    });
    await expect(client.mutation(api.tickets.checkInByTicketId, args)).resolves.toMatchObject({
      alreadyCheckedIn: true,
    });
  }

  const updated = await t.run(async (ctx) => ({
    event: await eventWithCounts(ctx, event._id),
    counts: await eventCheckInCounts(ctx, event._id),
  }));

  expect(updated.event?.registeredCount).toBe(participantCount);
  expect(updated.counts.checkedInCount).toBe(participantCount);
});

test("cloud deployments block development mailbox and destructive seed operations", async () => {
  vi.stubEnv("CONVEX_CLOUD_URL", "https://launch-test.convex.cloud");

  try {
    const { t, event } = await setUpAccess();

    await expect(t.query(api.dev.outbox.list, {})).resolves.toBeNull();
    await expect(t.mutation(api.dev.outbox.clear, {})).rejects.toThrow(
      "The dev outbox only exists on a local Convex backend",
    );
    await expect(t.action(internal.dev.seed.reset, {})).rejects.toThrow(
      "Dev seed functions only run on a local Convex backend",
    );
    await expect(t.run((ctx) => eventWithCounts(ctx, event._id))).resolves.not.toBeNull();
  } finally {
    vi.unstubAllEnvs();
  }
});
