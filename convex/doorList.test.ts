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
  insertRegistration,
} from "@/convex/test/huiaFixtures.testHelper";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

async function seedDoorListEvent() {
  const t = convexTest(schema, modules);

  const seeded = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const admin = await insertAdmin(ctx, org._id);
    const helper = await insertHelper(ctx, org._id);
    const event = await insertEvent(ctx, { orgId: org._id });

    const dietaryFieldId = await ctx.db.insert("participantFields", {
      eventId: event._id,
      key: "dietary-notes",
      label: "Dietary notes",
      type: "text",
      filledBy: "participant",
      required: false,
      order: 0,
      optionAnswerCounts: {},
      optionsRevision: 0,
      answerCount: 1,
      updatedAt: Date.now(),
    });

    const internalFieldId = await ctx.db.insert("participantFields", {
      eventId: event._id,
      key: "internal-note",
      label: "Internal note",
      type: "text",
      filledBy: "admin",
      required: false,
      order: 1,
      optionAnswerCounts: {},
      optionsRevision: 0,
      answerCount: 1,
      updatedAt: Date.now(),
    });

    const alice = await insertRegistration(ctx, {
      event,
      name: "Alice Ng",
      email: "alice@example.com",
      fieldValues: {
        [dietaryFieldId]: {
          labelSnapshot: "Dietary notes",
          typeSnapshot: "text",
          value: "Nut allergy",
        },
        [internalFieldId]: {
          labelSnapshot: "Internal note",
          typeSnapshot: "text",
          value: "Do not print",
        },
      },
    });

    const bob = await insertRegistration(ctx, {
      event,
      name: "Bob Smith",
      email: "bob@example.com",
    });

    const disputeId = await ctx.db.insert("paymentDisputes", {
      stripeDisputeId: "dp_test",
      status: "needs_response",
      amountCents: 1000,
      updatedAt: Date.now(),
    });

    await ctx.db.patch("tickets", bob.ticket._id, {
      restriction: { kind: "suspended", disputeId },
    });

    return { org, admin, helper, event, dietaryFieldId, internalFieldId, alice, bob };
  });

  return { t, ...seeded };
}

const firstPage = { numItems: 500, cursor: null };

test("doorListPage returns printable registrations with only the selected answers", async () => {
  const { t, admin, event, dietaryFieldId, internalFieldId, alice, bob } =
    await seedDoorListEvent();

  const result = await t
    .withIdentity({ subject: admin.user.subject })
    .query(api.registrations.doorListPage, {
      eventId: event._id,
      fieldIds: [dietaryFieldId],
      paginationOpts: firstPage,
    });

  expect(result.isDone).toBe(true);
  expect(result.page).toHaveLength(2);

  const aliceRow = result.page.find((row) => row._id === alice.registration._id);
  const bobRow = result.page.find((row) => row._id === bob.registration._id);

  expect(aliceRow).toMatchObject({
    attendeeName: "Alice Ng",
    attendeeEmail: "alice@example.com",
    ticketRestriction: null,
    fieldValues: {
      [dietaryFieldId]: {
        labelSnapshot: "Dietary notes",
        typeSnapshot: "text",
        value: "Nut allergy",
      },
    },
  });
  expect(aliceRow?.fieldValues[internalFieldId]).toBeUndefined();
  expect(bobRow?.ticketRestriction).toEqual({ kind: "suspended" });
  expect(bobRow).not.toHaveProperty("ticket");
});

test("doorListPage refuses helpers", async () => {
  const { t, helper, event } = await seedDoorListEvent();

  await expect(
    t.withIdentity({ subject: helper.user.subject }).query(api.registrations.doorListPage, {
      eventId: event._id,
      fieldIds: [],
      paginationOpts: firstPage,
    }),
  ).rejects.toThrow("You do not have permission to perform this action");
});
