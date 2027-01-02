/// <reference types="vite/client" />
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { expect, test } from "vite-plus/test";
import { api, internal } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import schema from "@/convex/schema";
import {
  insertAdmin,
  insertDiscountCode,
  insertCampaign,
  insertEvent,
  insertExpiredCheckout,
  insertOrganization,
  insertRegistration,
  eventWithCounts,
} from "@/convex/test/huiaFixtures.testHelper";
import { addRegistrationCounts } from "@/convex/lib/registrationCounts";
import { personIndexFields } from "@/convex/lib/tablePages";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

const START_DATE = Date.UTC(2026, 10, 18);
const END_DATE = Date.UTC(2026, 10, 20);

function setUpApp() {
  return convexTest(schema, modules);
}

type TestApp = ReturnType<typeof setUpApp>;

async function eventChildren(t: TestApp, eventId: Id<"events">) {
  return await t.run(async (ctx) => ({
    fields: await ctx.db
      .query("participantFields")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .take(10),
    discountCodes: await ctx.db
      .query("discountCodes")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .take(10),
    template: await ctx.db
      .query("badgeTemplates")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .unique(),
    registrations: await ctx.db
      .query("registrations")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .take(10),
    waitlistEntries: await ctx.db
      .query("waitlistEntries")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .take(10),
    checkouts: await ctx.db
      .query("checkoutSessions")
      .withIndex("by_event_and_email", (q) => q.eq("eventId", eventId))
      .take(10),
    tickets: await ctx.db
      .query("tickets")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .take(10),
    campaigns: await ctx.db
      .query("emailCampaigns")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .take(10),
    deliveries: await ctx.db
      .query("emailDeliveries")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .take(10),
  }));
}

async function seedOriginal(t: TestApp) {
  return await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);
    const event = await insertEvent(ctx, { orgId: organization._id, status: "open" });
    const { user } = await insertAdmin(ctx, organization._id);
    const { registration } = await insertRegistration(ctx, { event });

    await ctx.db.insert("participantFields", {
      eventId: event._id,
      key: "shirt-size",
      label: "Shirt size",
      type: "select",
      required: true,
      options: [
        { id: "s", label: "S" },
        { id: "m", label: "M" },
        { id: "xs", label: "XS", removedAt: Date.now() },
      ],
      order: 0,
      answerCount: 7,
      optionAnswerCounts: { s: 4, xs: 3 },
      optionsRevision: 1,
      updatedAt: Date.now(),
    });

    const archivedAt = Date.now() - 1_000;

    await ctx.db.insert("participantFields", {
      eventId: event._id,
      key: "dietary-needs",
      label: "Dietary needs",
      type: "text",
      required: false,
      order: 1,
      optionAnswerCounts: {},
      optionsRevision: 0,
      answerCount: 3,
      archivedAt,
      updatedAt: Date.now(),
    });

    await insertDiscountCode(ctx, {
      event,
      code: "EARLYBIRD",
      type: "percent",
      value: 20,
      maxUses: 50,
      usedCount: 4,
    });

    const inactiveDiscount = await insertDiscountCode(ctx, {
      event,
      code: "PAUSED",
      type: "amount",
      value: 500,
      maxUses: 10,
      usedCount: 2,
    });

    await ctx.db.patch("discountCodes", inactiveDiscount._id, { active: false });
    const bannerStorageId = await ctx.storage.store(new Blob(["banner"]));
    const sponsorStorageId = await ctx.storage.store(new Blob(["sponsor"]));

    const templateId = await ctx.db.insert("badgeTemplates", {
      eventId: event._id,
      paperSize: "a4",
      badge: { widthMm: 80, heightMm: 50 },
      orgLogoHeightMm: 10,
      sponsorLogoHeightMm: 8,
      showLogo: true,
      showSponsorLogos: true,
      accentEnabled: true,
      accentColorSource: "organization",
      lineGapMm: 2,
      lines: [
        {
          id: "name-line",
          template: "{{ name }}",
          position: "middle",
          fontFamily: "Geist Mono",
          fontSizePt: 24,
          fontWeight: 700,
          textColor: "#18181b",
          order: 0,
        },
      ],
      sponsorLogos: [{ storageId: sponsorStorageId, order: 0 }],
      updatedAt: Date.now(),
    });

    await ctx.db.insert("badgeSponsorLogoUploads", {
      orgId: organization._id,
      eventId: event._id,
      templateId,
      claimedStorageId: sponsorStorageId,
      updatedAt: Date.now(),
    });

    await ctx.db.insert("waitlistEntries", {
      eventId: event._id,
      name: "Waitlisted Person",
      email: "waitlist@example.com",
      ...personIndexFields("Waitlisted Person", "waitlist@example.com"),
      updatedAt: Date.now(),
    });

    await insertExpiredCheckout(ctx, { event });

    const { _id: campaignId } = await insertCampaign(ctx, {
      event,
      createdByUserId: user._id,
      status: "sent",
      recipientCount: 1,
      batchesStarted: 1,
    });

    await ctx.db.insert("emailDeliveries", {
      campaignId,
      eventId: event._id,
      registrationId: registration._id,
      toAddress: registration.attendeeEmail,
      status: "sent",
      updatedAt: Date.now(),
    });

    await ctx.db.patch("events", event._id, {
      name: "Autumn Meetup",
      description: { type: "doc", content: [] },
      location: "Town Hall",
      latitude: -33.8688,
      longitude: 151.2093,
      startDate: START_DATE,
      endDate: END_DATE,
      lastDaySort: END_DATE,
      contactEmail: "hello@example.com",
      ticketPriceCents: 2_500,
      capacity: 60,
      allowMultipleRegistrationsPerEmail: true,
      waitlistConfirmationText: "We will email you.",
      bannerStorageId,
      releasedRegistrationCount: 1,
      registeredCount: 3,
      checkedInCount: 2,
      heldCount: 5,
    });
    await addRegistrationCounts(ctx, event._id, { waitlistCount: 1 });

    return { event, user, bannerStorageId, sponsorStorageId };
  });
}

test("duplicating an event copies its reusable setup into a fresh draft", async () => {
  const t = setUpApp();
  const seeded = await seedOriginal(t);
  const asAdmin = t.withIdentity({ subject: seeded.user.subject });

  const duplicatedEventId = await asAdmin.mutation(api.events.edit.duplicate, {
    eventId: seeded.event._id,
    name: "  Autumn Meetup Copy  ",
  });

  const duplicated = await t.run(async (ctx) => await eventWithCounts(ctx, duplicatedEventId));

  if (!duplicated) throw new Error("Expected the duplicated event to exist");

  expect(duplicated.name).toBe("Autumn Meetup Copy");
  expect(duplicated.slug).not.toBe(seeded.event.slug);
  expect(duplicated.status).toBe("draft");
  expect(duplicated.isPublic).toBe(false);
  expect(duplicated.previewToken).toBeTruthy();
  expect(duplicated.registeredCount).toBe(0);
  expect(duplicated.releasedRegistrationCount ?? 0).toBe(0);
  expect(duplicated.checkedInCount).toBe(0);

  const stored = await t.run(async (ctx) => await ctx.db.get("events", duplicatedEventId));

  expect(stored?.registeredCount).toBeUndefined();
  expect(stored?.heldCount).toBeUndefined();
  expect(stored?.checkedInCount).toBeUndefined();
  expect(stored?.releasedRegistrationCount).toBeUndefined();
  expect(duplicated.waitlistCount).toBe(0);
  expect(duplicated.heldCount).toBe(0);
  expect(duplicated.updatedAt).toBeGreaterThanOrEqual(seeded.event.updatedAt);
  expect(duplicated.bannerStorageId).toBe(seeded.bannerStorageId);
  expect(duplicated.description).toEqual({ type: "doc", content: [] });
  expect(duplicated.location).toBe("Town Hall");
  expect(duplicated.latitude).toBe(-33.8688);
  expect(duplicated.longitude).toBe(151.2093);
  expect(duplicated.startDate).toBe(START_DATE);
  expect(duplicated.endDate).toBe(END_DATE);
  expect(duplicated.contactEmail).toBe("hello@example.com");
  expect(duplicated.ticketPriceCents).toBe(2_500);
  expect(duplicated.capacity).toBe(60);
  expect(duplicated.allowMultipleRegistrationsPerEmail).toBe(true);
  expect(duplicated.waitlistConfirmationText).toBe("We will email you.");
  expect(duplicated.imageUploadId).toBeUndefined();

  const children = await eventChildren(t, duplicatedEventId);

  expect(children.fields).toHaveLength(2);
  expect(children.fields.map((field) => field.key).toSorted((a, b) => a.localeCompare(b))).toEqual([
    "dietary-needs",
    "shirt-size",
  ]);
  expect(children.fields.find((field) => field.key === "shirt-size")?.options).toEqual([
    { id: "s", label: "S" },
    { id: "m", label: "M" },
  ]);
  expect(children.fields.every((field) => field.answerCount === 0)).toBe(true);

  const archivedField = children.fields.find((field) => field.key === "dietary-needs");

  expect(archivedField?.archivedAt).toBeDefined();
  expect(children.fields.find((field) => field.key === "shirt-size")?.archivedAt).toBeUndefined();

  expect(children.discountCodes).toHaveLength(2);
  expect(children.discountCodes.every((discount) => discount.usedCount === 0)).toBe(true);
  expect(children.discountCodes.find((discount) => discount.code === "EARLYBIRD")?.active).toBe(
    true,
  );
  expect(children.discountCodes.find((discount) => discount.code === "PAUSED")?.active).toBe(false);

  expect(children.template?.eventId).toBe(duplicatedEventId);
  expect(children.template?.sponsorLogos).toEqual([
    { storageId: seeded.sponsorStorageId, order: 0 },
  ]);
  expect(children.template?.lines).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: "name-line" })]),
  );

  expect(children.registrations).toHaveLength(0);
  expect(children.waitlistEntries).toHaveLength(0);
  expect(children.checkouts).toHaveLength(0);
  expect(children.tickets).toHaveLength(0);
  expect(children.campaigns).toHaveLength(0);
  expect(children.deliveries).toHaveLength(0);
});

test("duplicating rejects an Event with more Discount Codes than it can copy atomically", async () => {
  const t = setUpApp();

  const { event, user } = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);
    const seededEvent = await insertEvent(ctx, { orgId: organization._id });
    const { user: seededAdmin } = await insertAdmin(ctx, organization._id);

    for (let index = 0; index <= 500; index += 1) {
      await ctx.db.insert("discountCodes", {
        eventId: seededEvent._id,
        code: `BULK-${index}`,
        type: "percent",
        value: 10,
        usedCount: 1,
        active: true,
        updatedAt: Date.now(),
      });
    }

    return { event: seededEvent, user: seededAdmin };
  });

  const asAdmin = t.withIdentity({ subject: user.subject });

  await expect(
    asAdmin.mutation(api.events.edit.duplicate, {
      eventId: event._id,
      name: "Bulk Code Copy",
    }),
  ).rejects.toThrow("This event has more than 500 discount codes and can't be duplicated");
});

test("only an admin can duplicate an event", async () => {
  const t = setUpApp();
  const seeded = await seedOriginal(t);

  await expect(
    t.mutation(api.events.edit.duplicate, { eventId: seeded.event._id, name: "Copy" }),
  ).rejects.toThrow("You do not have access to this organisation");
});

test("an event being deleted cannot be duplicated", async () => {
  const t = setUpApp();
  const seeded = await seedOriginal(t);
  const asAdmin = t.withIdentity({ subject: seeded.user.subject });

  await t.run(async (ctx) => {
    await ctx.db.patch("events", seeded.event._id, { deletingAt: Date.now() });
  });

  await expect(
    asAdmin.mutation(api.events.edit.duplicate, { eventId: seeded.event._id, name: "Copy" }),
  ).rejects.toThrow("An event being deleted can't be duplicated");
});

test("deleting a duplicate keeps the original event's banner and sponsor logos", async () => {
  const t = setUpApp();
  const seeded = await seedOriginal(t);
  const asAdmin = t.withIdentity({ subject: seeded.user.subject });

  const duplicatedEventId = await asAdmin.mutation(api.events.edit.duplicate, {
    eventId: seeded.event._id,
    name: "Autumn Meetup Copy",
  });

  await t.mutation(internal.events.lifecycle.cascadeDelete, { eventId: duplicatedEventId });

  const original = await t.run(async (ctx) => await eventWithCounts(ctx, seeded.event._id));

  expect(original?.bannerStorageId).toBe(seeded.bannerStorageId);
  expect((await eventChildren(t, duplicatedEventId)).template).toBeNull();

  const remainingStorage = await t.run(async (ctx) => ({
    banner: (await ctx.storage.get(seeded.bannerStorageId)) !== null,
    sponsor: (await ctx.storage.get(seeded.sponsorStorageId)) !== null,
  }));

  expect(remainingStorage.banner).toBe(true);
  expect(remainingStorage.sponsor).toBe(true);
});

test("deleting the original keeps its duplicate's banner and sponsor logos", async () => {
  const t = setUpApp();
  const seeded = await seedOriginal(t);
  const asAdmin = t.withIdentity({ subject: seeded.user.subject });

  const duplicatedEventId = await asAdmin.mutation(api.events.edit.duplicate, {
    eventId: seeded.event._id,
    name: "Autumn Meetup Copy",
  });

  await t.mutation(internal.events.lifecycle.cascadeDelete, { eventId: seeded.event._id });

  expect((await eventChildren(t, seeded.event._id)).template).toBeNull();
  expect((await eventChildren(t, duplicatedEventId)).template?.sponsorLogos).toEqual([
    { storageId: seeded.sponsorStorageId, order: 0 },
  ]);

  const remainingStorage = await t.run(async (ctx) => ({
    banner: (await ctx.storage.get(seeded.bannerStorageId)) !== null,
    sponsor: (await ctx.storage.get(seeded.sponsorStorageId)) !== null,
  }));

  expect(remainingStorage).toEqual({ banner: true, sponsor: true });
});
