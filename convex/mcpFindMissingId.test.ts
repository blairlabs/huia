/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
import schema from "@/convex/schema";
import { registerBetterAuth } from "@/convex/test/betterAuth";
import {
  insertAdmin,
  insertDiscountCode,
  insertEvent,
  insertHelper,
  insertOrganization,
  insertRegistration,
} from "@/convex/test/huiaFixtures";
import { MAX_PARTICIPANT_FIELDS } from "@/shared/limits";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);
const authModules = import.meta.glob("./betterAuth/**/*.ts");

async function setUp() {
  const app = convexTest(schema, modules);

  registerBetterAuth(app, authModules);

  const fixture = await app.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const admin = await insertAdmin(ctx, org._id);
    const helper = await insertHelper(ctx, org._id);
    const event = await insertEvent(ctx, { orgId: org._id, status: "open" });
    const { ticket } = await insertRegistration(ctx, { event });
    const discountCode = await insertDiscountCode(ctx, { event });

    return { admin, helper, event, ticket, discountCode };
  });

  const admin = app.withIdentity({ subject: fixture.admin.user.subject });

  await admin.mutation(api.events.edit.update, { eventId: fixture.event._id, name: "Renamed" });

  const auditEntry = await app.run(async (ctx) => await ctx.db.query("auditLog").first());

  if (!auditEntry) throw new Error("Expected an audit entry");

  return {
    admin,
    helper: app.withIdentity({ subject: fixture.helper.user.subject }),
    eventId: fixture.event._id,
    ticketId: fixture.ticket._id,
    discountCodeId: fixture.discountCode._id,
    auditEntryId: auditEntry._id,
  };
}

test("a Helper learns nothing about records their role can't read", async () => {
  const { admin, helper, eventId, ticketId, discountCodeId, auditEntryId } = await setUp();

  const readable = [
    { arg: "eventId", table: "events", id: eventId },
    { arg: "ticketId", table: "tickets", id: ticketId },
  ] as const;

  expect(await helper.query(api.mcp.findMissingId, { ids: [...readable] })).toBeNull();

  for (const lookup of [
    { arg: "discountCodeId", table: "discountCodes", id: discountCodeId },
    { arg: "entryId", table: "auditLog", id: auditEntryId },
  ] as const) {
    expect(await admin.query(api.mcp.findMissingId, { ids: [lookup] })).toBeNull();
    expect(await helper.query(api.mcp.findMissingId, { ids: [lookup] })).toEqual(lookup);
    expect(
      await helper.query(api.mcp.findMissingId, { ids: [{ ...lookup, id: "doesnotexist123" }] }),
    ).toEqual({ ...lookup, id: "doesnotexist123" });
  }
});

test("a batch larger than any tool sends is refused", async () => {
  const { admin, eventId } = await setUp();

  const lookup = { arg: "eventId", table: "events", id: eventId } as const;

  expect(
    await admin.query(api.mcp.findMissingId, {
      ids: Array.from({ length: MAX_PARTICIPANT_FIELDS + 1 }, () => lookup),
    }),
  ).toBeNull();

  await expect(
    admin.query(api.mcp.findMissingId, {
      ids: Array.from({ length: MAX_PARTICIPANT_FIELDS + 2 }, () => lookup),
    }),
  ).rejects.toThrow(`Check at most ${MAX_PARTICIPANT_FIELDS + 1} ids at once`);
});
