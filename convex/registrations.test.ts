/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { LIST_LIMIT } from "./lib/limits";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

const identity = { subject: "user_list-test" };

async function seedEventWithRegistrations(
  t: ReturnType<typeof convexTest>,
  count: number,
): Promise<{ eventId: Id<"events">; registrationIds: Id<"registrations">[] }> {
  return await t.run(async (ctx) => {
    const orgId = await ctx.db.insert("organizations", {
      workosOrgId: "org_list-test",
      name: "List Test Events",
      slug: "list-test-events",
      publicEventCount: 0,
      updatedAt: Date.now(),
    });
    const userId = await ctx.db.insert("users", {
      workosUserId: identity.subject,
      email: "list-test@example.com",
      updatedAt: Date.now(),
    });
    await ctx.db.insert("memberships", {
      orgId,
      userId,
      workosUserId: identity.subject,
      workosMembershipId: "membership_list-test",
      role: "owner",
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
      allowMultipleRegistrationsPerEmail: false,
      registeredCount: count,
      checkedInCount: 0,
      waitlistCount: 0,
      startDateSort: 0,
      creationTimeDescSort: 0,
      updatedAt: Date.now(),
    });

    const registrationIds: Id<"registrations">[] = [];
    for (let index = 0; index < count; index += 1) {
      const registrationId = await ctx.db.insert("registrations", {
        eventId,
        attendeeName: `Participant ${String(index).padStart(3, "0")}`,
        attendeeEmail: `participant${index}@example.com`,
        fieldValues: {},
        updatedAt: Date.now(),
      });
      await ctx.db.insert("tickets", {
        registrationId,
        eventId,
        accessToken: `token-${index}`,
        totpSecret: `secret-${index}`,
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

// A query that caps with .take(LIST_LIMIT) returns exactly LIST_LIMIT rows and
// reports it as the whole list, so this test fails if the cap goes silent.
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
