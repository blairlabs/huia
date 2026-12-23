/// <reference types="vite/client" />
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { expect, test } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { DEFAULT_TIME_ZONE, todayInTimeZone } from "@/shared/time-zone";
import { FALLBACK_COUNTRY } from "@/shared/phone";
import { createDefaultCheckInSessions } from "@/shared/check-in-sessions";
import schema from "@/convex/schema";
import { insertEvent, insertRegistration } from "@/convex/test/huiaFixtures";
import type { TestConvexApp } from "@/convex/test/huiaFixtures";
import { personIndexFields } from "@/convex/lib/tablePages";
import { itemAt } from "@/shared/item-at-test-helper";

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
      country: FALLBACK_COUNTRY,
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
      role: "admin",
      status: "active",
      updatedAt: Date.now(),
    });

    const eventId = await ctx.db.insert("events", {
      orgId,
      slug: "list-test-event",
      name: "List Test Event",
      status: "open",
      isPublic: true,
      ticketPriceCents: 0,
      capacity: 0,
      allowMultipleRegistrationsPerEmail: false,
      allowlistOnly: false,
      ...createDefaultCheckInSessions(),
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
        ...personIndexFields(
          `Participant ${String(index).padStart(3, "0")}`,
          `participant${index}@example.com`,
        ),
        fieldValues: {},
        createdDay: todayInTimeZone(DEFAULT_TIME_ZONE),
        updatedAt: Date.now(),
      });

      await ctx.db.insert("tickets", {
        registrationId,
        eventId,
        accessToken: `token-${index}`,
        totpSecret: `secret-${index}`,
        checkIns: {},
        hasCheckIn: false,
        updatedAt: Date.now(),
      });
      registrationIds.push(registrationId);
    }

    return { eventId, registrationIds };
  });
}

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
    registrationIds: [itemAt(registrationIds, 0), itemAt(registrationIds, 0)],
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
    const first = await ctx.db.get("registrations", itemAt(registrationIds, 0));

    if (!first) throw new Error("Expected the seeded registration");
    const event = await ctx.db.get("events", first.eventId);

    if (!event) throw new Error("Expected the seeded event");
    const otherEvent = await insertEvent(ctx, { orgId: event.orgId });

    return (await insertRegistration(ctx, { event: otherEvent })).registration._id;
  });

  await expect(
    t.withIdentity(identity).mutation(api.registrations.removeMany, {
      registrationIds: [itemAt(registrationIds, 0), otherRegistrationId],
    }),
  ).rejects.toThrow("Registrations must belong to the same event");
});
