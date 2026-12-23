/// <reference types="vite/client" />
import type { EmailId } from "@convex-dev/resend";
import * as resendTest from "@convex-dev/resend/test";
import { Result } from "effect";
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { components, internal } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { cancelEmail } from "@/convex/lib/resend";
import { EmailAlreadySentError, ResendProviderRejectedError } from "@/convex/lib/resendErrors";
import schema from "@/convex/schema";
import { loggedLines } from "@/convex/lib/log.testHelper";
import {
  insertAdmin,
  insertEvent,
  insertOrganization,
  insertRegistration,
  richTextDoc,
} from "@/convex/test/huiaFixtures";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

type TestApp = ReturnType<typeof setUpApp>;

function emailId(value: string): EmailId {
  // SAFETY: Resend's EmailId is a branded string; the test only needs the component's wire shape.
  // eslint-disable-next-line typescript/no-unsafe-type-assertion -- Resend's EmailId is a branded string; the test only needs the component's wire shape.
  return value as EmailId;
}

function setUpApp() {
  const t = convexTest(schema, modules);
  resendTest.register(t);

  return t;
}

async function seedQueuedDelivery(t: TestApp, resendEmailId: EmailId) {
  return await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);
    const event = await insertEvent(ctx, { orgId: organization._id });
    const { user } = await insertAdmin(ctx, organization._id);
    const { registration } = await insertRegistration(ctx, { event });

    const campaignId = await ctx.db.insert("emailCampaigns", {
      eventId: event._id,
      subject: "Event update",
      fields: [],
      status: "sent",
      createdByUserId: user._id,
      recipientCount: 1,
      batchesStarted: 1,
      updatedAt: Date.now(),
    });

    await ctx.db.insert("emailCampaignBodies", {
      campaignId,
      eventId: event._id,
      body: richTextDoc("Hello {{ name }}"),
    });

    const deliveryId = await ctx.db.insert("emailDeliveries", {
      campaignId,
      eventId: event._id,
      registrationId: registration._id,
      toAddress: registration.attendeeEmail,
      status: "queued",
      resendEmailId,
      updatedAt: Date.now(),
    });

    return { event, deliveryId };
  });
}

function eventById(t: TestApp, eventId: Doc<"events">["_id"]) {
  return t.run(async (ctx) => await ctx.db.get("events", eventId));
}

async function createRemovedEmailId(t: TestApp): Promise<EmailId> {
  const createdId = await t.mutation(components.resend.lib.createManualEmail, {
    from: "tickets@events.local",
    to: "participant@example.com",
    subject: "Event update",
  });

  await t.mutation(components.resend.lib.cleanupAbandonedEmails, { olderThan: -1 });

  return emailId(createdId);
}

afterEach(() => {
  vi.restoreAllMocks();
});

test("deleting an event removes its confirmation resend records", async () => {
  const t = setUpApp();

  const event = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);
    const seededEvent = await insertEvent(ctx, { orgId: organization._id });

    await ctx.db.insert("confirmationResends", {
      eventId: seededEvent._id,
      email: "ana@example.com",
      lastRequestedAt: Date.now(),
      recentRequestTimes: [Date.now()],
      totalCount: 1,
    });

    return seededEvent;
  });

  await t.mutation(internal.events.lifecycle.cascadeDelete, { eventId: event._id });

  const remaining = await t.run(
    async (ctx) =>
      await ctx.db
        .query("confirmationResends")
        .withIndex("by_event", (q) => q.eq("eventId", event._id))
        .take(10),
  );

  expect(remaining).toHaveLength(0);
});

test("deleting an event logs a queued email it could not cancel and keeps deleting", async () => {
  const t = setUpApp();
  const removedEmailId = await createRemovedEmailId(t);
  const { event, deliveryId } = await seedQueuedDelivery(t, removedEmailId);
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});

  await t.mutation(internal.events.lifecycle.cascadeDelete, { eventId: event._id });

  expect(loggedLines(logged)).toContainEqual(
    expect.objectContaining({
      message:
        "Could not cancel a queued email while deleting an event because its email record was not found. Check the logged resendEmailId against the Convex Resend component's email queue.",
      deliveryId,
      resendEmailId: removedEmailId,
    }),
  );
  expect(await eventById(t, event._id)).toBeNull();

  const remainingBodies = await t.run(
    async (ctx) =>
      await ctx.db
        .query("emailCampaignBodies")
        .withIndex("by_event", (q) => q.eq("eventId", event._id))
        .take(10),
  );

  expect(remainingBodies).toHaveLength(0);
});

test("deleting an event ignores a queued email that already left the queue", async () => {
  const t = setUpApp();

  const sentEmailId = await t.mutation(components.resend.lib.createManualEmail, {
    from: "tickets@events.local",
    to: "participant@example.com",
    subject: "Event update",
  });

  await t.mutation(components.resend.lib.updateManualEmail, {
    emailId: sentEmailId,
    status: "sent",
  });
  const { event } = await seedQueuedDelivery(t, emailId(sentEmailId));
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});

  await t.mutation(internal.events.lifecycle.cascadeDelete, { eventId: event._id });

  expect(logged).not.toHaveBeenCalled();
  expect(await eventById(t, event._id)).toBeNull();
});

test("cancelEmail returns typed EmailAlreadySentError and ResendProviderRejectedError values", async () => {
  const t = setUpApp();
  const removedEmailId = await createRemovedEmailId(t);

  const sentEmailId = await t.mutation(components.resend.lib.createManualEmail, {
    from: "tickets@events.local",
    to: "participant@example.com",
    subject: "Event update",
  });

  await t.mutation(components.resend.lib.updateManualEmail, {
    emailId: sentEmailId,
    status: "sent",
  });

  await t.run(async (ctx) => {
    const alreadySent = await cancelEmail(ctx, emailId(sentEmailId));
    const alreadySentError = Result.isFailure(alreadySent) ? alreadySent.failure : null;

    expect(alreadySentError).toBeInstanceOf(EmailAlreadySentError);
    expect(alreadySentError).toMatchObject({
      operation: "cancelEmail",
      reason: "AlreadySent",
      emailId: sentEmailId,
    });

    const missing = await cancelEmail(ctx, removedEmailId);
    const missingError = Result.isFailure(missing) ? missing.failure : null;

    expect(missingError).toBeInstanceOf(ResendProviderRejectedError);
    expect(missingError).toMatchObject({
      operation: "cancelEmail",
      reason: "EmailNotFound",
      emailId: removedEmailId,
    });

    await expect(cancelEmail(ctx, emailId("email_invalid"))).rejects.toThrow("Validator error");
  });
});

test("deleting an event propagates unexpected defects from cancelEmail instead of swallowing them", async () => {
  const t = convexTest(schema, modules);
  const { event } = await seedQueuedDelivery(t, emailId("email_defect"));

  await expect(
    t.mutation(internal.events.lifecycle.cascadeDelete, { eventId: event._id }),
  ).rejects.toThrow("resend");
});
