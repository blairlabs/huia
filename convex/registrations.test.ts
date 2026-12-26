/// <reference types="vite/client" />
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { expect, test } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import schema from "@/convex/schema";
import {
  insertAdmin,
  insertEvent,
  insertOrganization,
  insertRegistration,
  eventWithCounts,
} from "@/convex/test/huiaFixtures.testHelper";
import type { TestConvexApp } from "@/convex/test/huiaFixtures.testHelper";
import { itemAt } from "@/shared/item-at-test-helper";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

async function seedEventWithRegistrations(t: TestConvexApp, count: number) {
  return await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const { user } = await insertAdmin(ctx, org._id);
    const event = await insertEvent(ctx, { orgId: org._id });
    const registrationIds: Id<"registrations">[] = [];

    for (let index = 0; index < count; index += 1) {
      registrationIds.push((await insertRegistration(ctx, { event })).registration._id);
    }

    return {
      identity: { subject: user.subject },
      orgId: org._id,
      eventId: event._id,
      registrationIds,
    };
  });
}

test("removeMany deletes each registration once and updates the event counts", async () => {
  const t = convexTest(schema, modules);
  const { identity, eventId, registrationIds } = await seedEventWithRegistrations(t, 3);

  await t.withIdentity(identity).mutation(api.registrations.removeMany, {
    registrationIds: [
      itemAt(registrationIds, 0),
      itemAt(registrationIds, 1),
      itemAt(registrationIds, 0),
    ],
  });

  const { event, remaining } = await t.run(async (ctx) => ({
    event: await eventWithCounts(ctx, eventId),
    remaining: await ctx.db.query("registrations").collect(),
  }));

  expect(remaining.map((reg) => reg._id)).toEqual([registrationIds[2]]);
  expect(event?.registeredCount).toBe(1);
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
  const { identity, orgId, registrationIds } = await seedEventWithRegistrations(t, 2);

  const otherRegistrationId = await t.run(async (ctx) => {
    const otherEvent = await insertEvent(ctx, { orgId });

    return (await insertRegistration(ctx, { event: otherEvent })).registration._id;
  });

  await expect(
    t.withIdentity(identity).mutation(api.registrations.removeMany, {
      registrationIds: [itemAt(registrationIds, 0), otherRegistrationId],
    }),
  ).rejects.toThrow("Registrations must belong to the same event");
});
