/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { LIST_LIMIT } from "@/shared/limits";
import { DEFAULT_TIME_ZONE, todayInTimeZone } from "@/shared/time-zone";
import schema from "@/convex/schema";
import { insertEvent, insertRegistration } from "@/convex/test/lecternFixtures";
import type { TestConvexApp } from "@/convex/test/lecternFixtures";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

const identity = { subject: "user_list-test" };

async function seedEventWithRegistrations(
  t: TestConvexApp,
  count: number,
): Promise<{ eventId: Id<"events">; registrationIds: Id<"registrations">[] }> {
  return await t.run(async (ctx) => {
    const orgId = await ctx.db.insert("organizations", {
      name: "List Test Events",
      timeZone: DEFAULT_TIME_ZONE,
      links: [],
      updatedAt: Date.now(),
    });

    const userId = await ctx.db.insert("users", {
      subject: identity.subject,
      email: "list-test@example.com",
      nameCustomized: false,
      avatarCustomized: false,
      updatedAt: Date.now(),
    });

    await ctx.db.insert("memberships", {
      orgId,
      userId,
      status: "active",
      updatedAt: Date.now(),
    });

    const eventId = await ctx.db.insert("events", {
      orgId,
      slug: "list-test-event",
      name: "List Test Event",
      status: "accepting",
      isPublic: true,
      ticketPriceCents: 0,
      capacity: 0,
      allowMultipleRegistrationsPerEmail: false,
      allowlistOnly: false,
      registeredCount: count,
      checkedInCount: 0,
      waitlistCount: 0,
      heldCount: 0,
      lastDaySort: 0,
      updatedAt: Date.now(),
    });

    const registrationIds: Id<"registrations">[] = [];

    for (let index = 0; index < count; index += 1) {
      const registrationId = await ctx.db.insert("registrations", {
        eventId,
        attendeeName: `Participant ${String(index).padStart(3, "0")}`,
        attendeeEmail: `participant${index}@example.com`,
        fieldValues: {},
        createdDay: todayInTimeZone(DEFAULT_TIME_ZONE),
        updatedAt: Date.now(),
      });

      await ctx.db.insert("tickets", {
        registrationId,
        eventId,
        accessToken: `token-${index}`,
        totpSecret: `secret-${index}`,
        checkIn: { kind: "not-checked-in" },
        updatedAt: Date.now(),
      });
      registrationIds.push(registrationId);
    }

    return { eventId, registrationIds };
  });
}

test("a list of exactly LIST_LIMIT rows is complete, not truncated", async () => {
  const t = convexTest(schema, modules);
  const { eventId } = await seedEventWithRegistrations(t, LIST_LIMIT);

  const list = await t.withIdentity(identity).query(api.registrations.listForEvent, { eventId });

  expect(list.rows).toHaveLength(LIST_LIMIT);
  expect(list.total).toBe(LIST_LIMIT);
  expect(list.truncated).toBe(false);
});

test("a list past LIST_LIMIT reports its true total and that it is capped", async () => {
  const t = convexTest(schema, modules);
  const { eventId } = await seedEventWithRegistrations(t, LIST_LIMIT + 1);

  const list = await t.withIdentity(identity).query(api.registrations.listForEvent, { eventId });

  expect(list.rows).toHaveLength(LIST_LIMIT);
  expect(list.total).toBe(LIST_LIMIT + 1);
  expect(list.truncated).toBe(true);
});

test("each listed registration carries its own ticket", async () => {
  const t = convexTest(schema, modules);
  const { eventId, registrationIds } = await seedEventWithRegistrations(t, 3);

  const list = await t.withIdentity(identity).query(api.registrations.listForEvent, { eventId });

  const ticketsByRegistration = new Map(
    list.rows.map((row) => [row._id, row.ticket?.registrationId]),
  );

  for (const registrationId of registrationIds) {
    expect(ticketsByRegistration.get(registrationId)).toBe(registrationId);
  }
});

test("removeMany deletes the registrations and updates the event counts", async () => {
  const t = convexTest(schema, modules);
  const { eventId, registrationIds } = await seedEventWithRegistrations(t, 3);

  await t
    .withIdentity(identity)
    .mutation(api.registrations.removeMany, { registrationIds: registrationIds.slice(0, 2) });

  const { event, remaining } = await t.run(async (ctx) => ({
    event: await ctx.db.get("events", eventId),
    remaining: await ctx.db.query("registrations").collect(),
  }));

  expect(remaining.map((reg) => reg._id)).toEqual([registrationIds[2]]);
  expect(event?.registeredCount).toBe(1);
});

test("removeMany ignores a registration id passed twice", async () => {
  const t = convexTest(schema, modules);
  const { eventId, registrationIds } = await seedEventWithRegistrations(t, 3);

  await t.withIdentity(identity).mutation(api.registrations.removeMany, {
    registrationIds: [registrationIds[0], registrationIds[0]],
  });

  const event = await t.run(async (ctx) => await ctx.db.get("events", eventId));
  expect(event?.registeredCount).toBe(2);
});

test("removeMany refuses a caller who is not a member", async () => {
  const t = convexTest(schema, modules);
  const { registrationIds } = await seedEventWithRegistrations(t, 2);

  await expect(
    t.withIdentity({ subject: "someone-else" }).mutation(api.registrations.removeMany, {
      registrationIds,
    }),
  ).rejects.toThrow("You do not have access to this organisation");
  await expect(t.mutation(api.registrations.removeMany, { registrationIds })).rejects.toThrow(
    "You do not have access to this organisation",
  );
});

test("removeMany refuses registrations from different events", async () => {
  const t = convexTest(schema, modules);
  const { registrationIds } = await seedEventWithRegistrations(t, 2);

  const otherRegistrationId = await t.run(async (ctx) => {
    const first = await ctx.db.get("registrations", registrationIds[0]);

    if (!first) throw new Error("Expected the seeded registration");
    const event = await ctx.db.get("events", first.eventId);

    if (!event) throw new Error("Expected the seeded event");
    const otherEvent = await insertEvent(ctx, { orgId: event.orgId });

    return (await insertRegistration(ctx, { event: otherEvent })).registration._id;
  });

  await expect(
    t.withIdentity(identity).mutation(api.registrations.removeMany, {
      registrationIds: [registrationIds[0], otherRegistrationId],
    }),
  ).rejects.toThrow("Registrations must belong to the same event");
});
