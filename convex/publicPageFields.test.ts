/// <reference types="vite/client" />
import type { Value } from "convex/values";
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { expect, test } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
import schema from "@/convex/schema";
import {
  insertAdmin,
  insertEvent,
  insertOrganization,
  insertRegistration,
  richTextDoc,
} from "@/convex/test/huiaFixtures.testHelper";
import { itemAt } from "@/shared/item-at-test-helper";
import { TINY_PNG } from "@/shared/image-test-fixtures";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

const SCHEDULE = {
  startDate: Date.UTC(2026, 10, 18),
  endDate: Date.UTC(2026, 10, 19),
  startTime: 18 * 60,
  endTime: 21 * 60,
};

const EVENT_PAGE_EVENT_KEYS = [
  "_id",
  "contactEmail",
  "description",
  "endDate",
  "endTime",
  "imageSrcSet",
  "imageUrl",
  "isFull",
  "latitude",
  "location",
  "longitude",
  "name",
  "slug",
  "startDate",
  "startTime",
  "status",
  "ticketPriceCents",
  "waitlistConfirmationText",
];

const EVENT_CARD_KEYS = [
  "_id",
  "endDate",
  "endTime",
  "excerpt",
  "imageUrl",
  "isFull",
  "location",
  "name",
  "slug",
  "startDate",
  "startTime",
  "ticketPriceCents",
];

const EVENT_PAGE_ORG_KEYS = [
  "_id",
  "accentColor",
  "iconUrl",
  "links",
  "name",
  "privacyUrl",
  "refundPolicyUrl",
  "termsUrl",
  "timeZone",
];

function sortedKeys(value: Value | undefined): string[] {
  return Object.keys(value ?? {}).toSorted();
}

/** Fills in the optional Event and Organisation fields, both those the pages use and those they do not, because an unset field never appears in a response. */
async function setUpFilledInEvent() {
  const t = convexTest(schema, modules);

  const seeded = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const storageId = await ctx.storage.store(new Blob([TINY_PNG], { type: "image/png" }));

    await ctx.db.patch("organizations", org._id, {
      iconStorageId: storageId,
      logoStorageId: storageId,
      accentColor: "#0e7490",
      publicDescription: richTextDoc("About us"),
      termsUrl: "https://example.com/terms",
      privacyUrl: "https://example.com/privacy",
      refundPolicyUrl: "https://example.com/refunds",
      allowAiAssistants: true,
    });

    const event = await insertEvent(ctx, { orgId: org._id, capacity: 20 });

    await ctx.db.patch("events", event._id, {
      ...SCHEDULE,
      publishedAt: Date.now(),
      description: richTextDoc("About the event"),
      location: "Town Hall",
      latitude: -36.8485,
      longitude: 174.7633,
      contactEmail: "events@example.com",
      waitlistConfirmationText: "See you soon",
      bannerStorageId: storageId,
      bannerVariants: { primaryWidth: 1600 },
      previewToken: "preview-token",
      registeredCount: 0,
      checkedInCount: 0,
      heldCount: 0,
      releasedRegistrationCount: 0,
    });

    const { user } = await insertAdmin(ctx, org._id);

    return { event, user };
  });

  return { t, event: seeded.event, asAdmin: t.withIdentity({ subject: seeded.user.subject }) };
}

test("getByAccessToken returns only the fields the ticket page uses", async () => {
  const { t, event, asAdmin } = await setUpFilledInEvent();

  const { registration, ticket } = await t.run(
    async (ctx) =>
      await insertRegistration(ctx, { event, name: "Ana Ngata", email: "ana@example.com" }),
  );

  const choiceFieldId = await asAdmin.mutation(api.participantFields.create, {
    eventId: event._id,
    label: "Table",
    type: "select",
    required: false,
    filledBy: "admin",
    options: [{ id: "harbour", label: "Harbour" }],
  });

  const phoneFieldId = await asAdmin.mutation(api.participantFields.create, {
    eventId: event._id,
    label: "Contact number",
    type: "phone",
    required: false,
    filledBy: "admin",
  });

  await asAdmin.mutation(api.registrations.update, {
    registrationId: registration._id,
    attendeeName: registration.attendeeName,
    attendeeEmail: registration.attendeeEmail,
    checkedIn: false,
    answers: {
      [choiceFieldId]: { optionId: "harbour", label: "Harbour" },
      [phoneFieldId]: "+64211234567",
    },
  });

  const stored = await t.run(async (ctx) => await ctx.db.get("registrations", registration._id));

  expect(sortedKeys(stored?.fieldValues)).toEqual([choiceFieldId, phoneFieldId].toSorted());

  const page = await t.query(api.tickets.getByAccessToken, { accessToken: ticket.accessToken });

  expect(sortedKeys(page)).toEqual([
    "checkedInAt",
    "event",
    "hasPaymentReceipt",
    "org",
    "registration",
    "restriction",
  ]);
  expect(page?.registration).toStrictEqual({
    attendeeName: "Ana Ngata",
    attendeeEmail: "ana@example.com",
  });
  expect(sortedKeys(page?.event)).toEqual([
    "endDate",
    "endTime",
    "location",
    "name",
    "slug",
    "startDate",
    "startTime",
  ]);
  expect(sortedKeys(page?.org)).toEqual([
    "_id",
    "accentColor",
    "iconUrl",
    "links",
    "name",
    "timeZone",
  ]);
});

test("getPublic returns only the fields the event page uses", async () => {
  const { t, event } = await setUpFilledInEvent();

  const page = await t.query(api.events.queries.getPublic, { eventSlug: event.slug });

  expect(sortedKeys(page)).toEqual(["event", "fields", "org"]);
  expect(sortedKeys(page?.event)).toEqual(EVENT_PAGE_EVENT_KEYS);
  expect(sortedKeys(page?.org)).toEqual(EVENT_PAGE_ORG_KEYS);
});

test("getPreview returns only the fields the event page uses", async () => {
  const { t, event } = await setUpFilledInEvent();

  await t.run(async (ctx) => {
    await ctx.db.patch("events", event._id, { status: "draft", isPublic: false });
  });

  const page = await t.query(api.events.queries.getPreview, {
    eventSlug: event.slug,
    token: "preview-token",
  });

  expect(sortedKeys(page)).toEqual(["event", "fields", "org"]);
  expect(sortedKeys(page?.event)).toEqual(EVENT_PAGE_EVENT_KEYS);
  expect(sortedKeys(page?.org)).toEqual(EVENT_PAGE_ORG_KEYS);
});

test("the public Event list and feed say whether an Event is full, not how many spots are left", async () => {
  const { t } = await setUpFilledInEvent();

  const list = await t.query(api.organizations.listPublicEvents, {
    paginationOpts: { numItems: 10, cursor: null },
    now: 0,
  });

  const feed = await t.query(api.organizations.getEventFeed, { now: 0 });

  expect(sortedKeys(itemAt(list.page, 0))).toEqual([...EVENT_CARD_KEYS, "imageSrcSet"].toSorted());
  expect(sortedKeys(itemAt(feed?.events ?? [], 0))).toEqual(
    [...EVENT_CARD_KEYS, "publishedAt", "status"].toSorted(),
  );
});

test("getPublicPage returns only the fields the organisation page uses", async () => {
  const { t } = await setUpFilledInEvent();

  const page = await t.query(api.organizations.getPublicPage, {});

  expect(sortedKeys(page)).toEqual(["org"]);
  expect(sortedKeys(page?.org)).toEqual(
    [...EVENT_PAGE_ORG_KEYS, "country", "logoUrl", "publicDescription"].toSorted(),
  );
});
