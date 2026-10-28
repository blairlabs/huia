/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import schema from "./schema";
import { insertAdmin, insertEvent, insertOrganization } from "./test/lecternFixtures";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

async function seedWaitlist(t: ReturnType<typeof convexTest>, entriesPerEvent: number) {
  return await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const { user } = await insertAdmin(ctx, org._id);
    const events: Doc<"events">[] = [];
    const entryIds = [];

    for (const slug of ["first-event", "second-event"]) {
      const event = await insertEvent(ctx, { orgId: org._id, slug, status: "waitlist" });
      await ctx.db.patch("events", event._id, { waitlistCount: entriesPerEvent });
      events.push(event);
      const ids = [];

      for (let index = 0; index < entriesPerEvent; index += 1) {
        ids.push(
          await ctx.db.insert("waitlistEntries", {
            eventId: event._id,
            name: `Entry ${index}`,
            email: `${slug}-${index}@example.com`,
            updatedAt: Date.now(),
          }),
        );
      }

      entryIds.push(ids);
    }

    return { identity: { subject: user.subject }, events, entryIds };
  });
}

test("removeMany deletes the entries once each and lowers the waitlist count", async () => {
  const t = convexTest(schema, modules);
  const { identity, events, entryIds } = await seedWaitlist(t, 3);
  const [first, second] = entryIds[0];

  await t
    .withIdentity(identity)
    .mutation(api.waitlist.removeMany, { entryIds: [first, second, first] });

  const { event, remaining } = await t.run(async (ctx) => ({
    event: await ctx.db.get("events", events[0]._id),
    remaining: await ctx.db
      .query("waitlistEntries")
      .withIndex("by_event", (q) => q.eq("eventId", events[0]._id))
      .take(10),
  }));

  expect(remaining).toHaveLength(1);
  expect(event?.waitlistCount).toBe(1);
});

test("removeMany refuses a caller who is not a member", async () => {
  const t = convexTest(schema, modules);
  const { entryIds } = await seedWaitlist(t, 2);

  await expect(
    t
      .withIdentity({ subject: "someone-else" })
      .mutation(api.waitlist.removeMany, { entryIds: entryIds[0] }),
  ).rejects.toThrow("You do not have access to this organisation");
});

test("removeMany refuses entries from different events", async () => {
  const t = convexTest(schema, modules);
  const { identity, entryIds } = await seedWaitlist(t, 2);

  await expect(
    t
      .withIdentity(identity)
      .mutation(api.waitlist.removeMany, { entryIds: [entryIds[0][0], entryIds[1][0]] }),
  ).rejects.toThrow("Waitlist entries must belong to the same event");
});
