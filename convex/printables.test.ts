/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import {
  insertAdmin,
  insertEvent,
  insertOrganization,
  insertRegistration,
} from "./test/lecternFixtures";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

async function setUpReprint() {
  const t = convexTest(schema, modules);

  const { event, organization, user, membership, ticket } = await t.run(async (ctx) => {
    const seededOrganization = await insertOrganization(ctx);
    const seededEvent = await insertEvent(ctx, { orgId: seededOrganization._id });
    const seededAdmin = await insertAdmin(ctx, seededOrganization._id);

    const seededRegistration = await insertRegistration(ctx, {
      event: seededEvent,
      name: "Ada Lovelace",
      email: "ada@example.com",
    });

    return {
      organization: seededOrganization,
      event: seededEvent,
      user: seededAdmin.user,
      membership: seededAdmin.membership,
      registration: seededRegistration.registration,
      ticket: seededRegistration.ticket,
    };
  });

  return {
    t,
    organization,
    event,
    user,
    membership,
    ticket,
    asAdmin: t.withIdentity({ subject: user.subject }),
  };
}

test("a reprint records who asked for it and updates the ticket summary", async () => {
  const { t, event, ticket, membership, user, asAdmin } = await setUpReprint();

  const first = await asAdmin.mutation(api.printables.recordBadgeReprint, {
    eventId: event._id,
    registrationId: ticket.registrationId,
  });

  const state = await t.run(async (ctx) => ({
    reprints: await ctx.db
      .query("badgeReprints")
      .withIndex("by_registration", (q) => q.eq("registrationId", ticket.registrationId))
      .take(10),
    ticket: await ctx.db.get("tickets", ticket._id),
  }));

  expect(state.reprints).toHaveLength(1);
  expect(state.reprints[0].membershipId).toBe(membership._id);
  expect(state.reprints[0].reprintedAt).toBe(first.reprintedAt);
  expect(state.ticket?.badgeReprintCount).toBe(1);
  expect(state.ticket?.lastBadgeReprintedAt).toBe(first.reprintedAt);
  expect(state.ticket?.lastBadgeReprintedBy).toBe(membership._id);

  const list = await asAdmin.query(api.registrations.listForEvent, { eventId: event._id });

  expect(list.rows[0].badgeReprint).toEqual({
    count: 1,
    lastReprintedAt: first.reprintedAt,
    lastReprintedBy: user.email,
  });
});

test("a second reprint counts towards the repeat-request history", async () => {
  const { event, ticket, asAdmin } = await setUpReprint();

  await asAdmin.mutation(api.printables.recordBadgeReprint, {
    eventId: event._id,
    registrationId: ticket.registrationId,
  });

  const second = await asAdmin.mutation(api.printables.recordBadgeReprint, {
    eventId: event._id,
    registrationId: ticket.registrationId,
  });

  expect(second.count).toBe(2);

  const matches = await asAdmin.query(api.registrations.searchForEvent, {
    eventId: event._id,
    term: "Ada",
  });

  expect(matches[0].badgeReprint?.count).toBe(2);
});

test("the public ticket shows the reprint count and time without naming the admin", async () => {
  const { t, event, ticket, asAdmin } = await setUpReprint();

  await asAdmin.mutation(api.printables.recordBadgeReprint, {
    eventId: event._id,
    registrationId: ticket.registrationId,
  });

  const view = await t.query(api.tickets.getByAccessToken, { accessToken: ticket.accessToken });

  expect(view?.badgeReprint?.count).toBe(1);
  expect(view?.badgeReprint).not.toHaveProperty("lastReprintedBy");
});

test("only an admin can record a reprint", async () => {
  const { t, event, ticket } = await setUpReprint();

  await expect(
    t.mutation(api.printables.recordBadgeReprint, {
      eventId: event._id,
      registrationId: ticket.registrationId,
    }),
  ).rejects.toThrow("You do not have access to this organisation");
});

test("deleting a participant removes their reprint history", async () => {
  const { t, event, ticket, asAdmin } = await setUpReprint();

  await asAdmin.mutation(api.printables.recordBadgeReprint, {
    eventId: event._id,
    registrationId: ticket.registrationId,
  });
  await asAdmin.mutation(api.registrations.remove, {
    registrationId: ticket.registrationId,
  });

  const reprints = await t.run(
    async (ctx) =>
      await ctx.db
        .query("badgeReprints")
        .withIndex("by_registration", (q) => q.eq("registrationId", ticket.registrationId))
        .take(10),
  );

  expect(reprints).toEqual([]);
});

test("deleting a participant continues cleanup past the first reprint batch", async () => {
  const { t, event, ticket, membership, asAdmin } = await setUpReprint();

  await t.run(async (ctx) => {
    for (let index = 0; index < 101; index += 1) {
      await ctx.db.insert("badgeReprints", {
        eventId: event._id,
        registrationId: ticket.registrationId,
        membershipId: membership._id,
        reprintedAt: Date.now() + index,
      });
    }
  });

  await asAdmin.mutation(api.registrations.remove, {
    registrationId: ticket.registrationId,
  });

  const afterFirstBatch = await t.run(
    async (ctx) =>
      await ctx.db
        .query("badgeReprints")
        .withIndex("by_registration", (q) => q.eq("registrationId", ticket.registrationId))
        .take(200),
  );

  expect(afterFirstBatch).toHaveLength(1);

  await t.finishAllScheduledFunctions(() => {});

  const afterScheduledBatch = await t.run(
    async (ctx) =>
      await ctx.db
        .query("badgeReprints")
        .withIndex("by_registration", (q) => q.eq("registrationId", ticket.registrationId))
        .take(200),
  );

  expect(afterScheduledBatch).toEqual([]);
});

test("a participant from another event cannot be reprinted through this event", async () => {
  const { t, event, ticket, user } = await setUpReprint();

  const otherEvent = await t.run(async (ctx) => {
    const org = await ctx.db.get("organizations", event.orgId);

    if (!org) throw new Error("Expected the seeded organisation");

    return await insertEvent(ctx, { orgId: org._id });
  });

  await expect(
    t.withIdentity({ subject: user.subject }).mutation(api.printables.recordBadgeReprint, {
      eventId: otherEvent._id,
      registrationId: ticket.registrationId,
    }),
  ).rejects.toThrow("Participant not found");
});
