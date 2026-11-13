/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import schema from "./schema";
import { insertAdmin, insertEvent, insertOrganization } from "./test/lecternFixtures";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

const TOWN_HALL = {
  location: "Town Hall",
  latitude: -33.8688,
  longitude: 151.2093,
};

const START_DATE = Date.UTC(2026, 10, 18);
const END_DATE = Date.UTC(2026, 10, 20);
const DAY_MS = 24 * 60 * 60 * 1000;

async function setUpEvent(status: Doc<"events">["status"] = "accepting") {
  const t = convexTest(schema, modules);

  const { event, user } = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);
    const seededEvent = await insertEvent(ctx, { orgId: organization._id, status });
    const { user: seededAdmin } = await insertAdmin(ctx, organization._id);

    return { event: seededEvent, user: seededAdmin };
  });

  return { t, event, asAdmin: t.withIdentity({ subject: user.subject }) };
}

async function seedLocation(
  t: ReturnType<typeof convexTest>,
  eventId: Awaited<ReturnType<typeof setUpEvent>>["event"]["_id"],
  location: { location?: string; latitude?: number; longitude?: number },
) {
  await t.run(async (ctx) => {
    await ctx.db.patch("events", eventId, location);
  });
}

async function seedEventFields(
  t: ReturnType<typeof convexTest>,
  eventId: Awaited<ReturnType<typeof setUpEvent>>["event"]["_id"],
  fields: { startDate?: number; endDate?: number; contactEmail?: string },
) {
  await t.run(async (ctx) => {
    await ctx.db.patch("events", eventId, fields);
  });
}

test("location: null clears the label and its coordinates together", async () => {
  const { t, event, asAdmin } = await setUpEvent();

  await seedLocation(t, event._id, TOWN_HALL);

  await asAdmin.mutation(api.events.update, { eventId: event._id, location: null });

  const updated = await asAdmin.query(api.events.getById, { eventId: event._id });

  expect(updated?.location).toBeUndefined();
  expect(updated?.latitude).toBeUndefined();
  expect(updated?.longitude).toBeUndefined();
});

test("a label with coordinates persists both", async () => {
  const { event, asAdmin } = await setUpEvent();

  await asAdmin.mutation(api.events.update, {
    eventId: event._id,
    location: "  Town Hall  ",
    latitude: TOWN_HALL.latitude,
    longitude: TOWN_HALL.longitude,
  });

  const updated = await asAdmin.query(api.events.getById, { eventId: event._id });

  expect(updated?.location).toBe("Town Hall");
  expect(updated?.latitude).toBe(TOWN_HALL.latitude);
  expect(updated?.longitude).toBe(TOWN_HALL.longitude);
});

test("one coordinate without the other is rejected", async () => {
  const { event, asAdmin } = await setUpEvent();

  await expect(
    asAdmin.mutation(api.events.update, {
      eventId: event._id,
      location: "Town Hall",
      latitude: TOWN_HALL.latitude,
    }),
  ).rejects.toThrow("A map pin needs both a latitude and a longitude");
});

test("out-of-range coordinates are rejected", async () => {
  const { event, asAdmin } = await setUpEvent();

  await expect(
    asAdmin.mutation(api.events.update, {
      eventId: event._id,
      location: "Town Hall",
      latitude: 91,
      longitude: TOWN_HALL.longitude,
    }),
  ).rejects.toThrow("Enter a valid latitude and longitude");
});

test("coordinates with an empty label are rejected", async () => {
  const { event, asAdmin } = await setUpEvent();

  await expect(
    asAdmin.mutation(api.events.update, {
      eventId: event._id,
      location: "   ",
      latitude: TOWN_HALL.latitude,
      longitude: TOWN_HALL.longitude,
    }),
  ).rejects.toThrow("Add a location name for the map pin");
});

test("coordinates without any location label are rejected when location is omitted", async () => {
  const { event, asAdmin } = await setUpEvent();

  await expect(
    asAdmin.mutation(api.events.update, {
      eventId: event._id,
      latitude: TOWN_HALL.latitude,
      longitude: TOWN_HALL.longitude,
    }),
  ).rejects.toThrow("Add a location name for the map pin");

  const updated = await asAdmin.query(api.events.getById, { eventId: event._id });

  expect(updated?.latitude).toBeUndefined();
  expect(updated?.longitude).toBeUndefined();
});

test("a changed label without coordinates clears the old coordinates", async () => {
  const { t, event, asAdmin } = await setUpEvent();

  await seedLocation(t, event._id, TOWN_HALL);

  await asAdmin.mutation(api.events.update, { eventId: event._id, location: "Town Library" });

  const updated = await asAdmin.query(api.events.getById, { eventId: event._id });

  expect(updated?.location).toBe("Town Library");
  expect(updated?.latitude).toBeUndefined();
  expect(updated?.longitude).toBeUndefined();
});

test("a same-label update without coordinates keeps the coordinates", async () => {
  const { t, event, asAdmin } = await setUpEvent();

  await seedLocation(t, event._id, TOWN_HALL);

  await asAdmin.mutation(api.events.update, { eventId: event._id, location: "  Town Hall  " });

  const updated = await asAdmin.query(api.events.getById, { eventId: event._id });

  expect(updated?.location).toBe("Town Hall");
  expect(updated?.latitude).toBe(TOWN_HALL.latitude);
  expect(updated?.longitude).toBe(TOWN_HALL.longitude);
});

test("a location label over the character cap is rejected", async () => {
  const { event, asAdmin } = await setUpEvent();

  await expect(
    asAdmin.mutation(api.events.update, {
      eventId: event._id,
      location: "a".repeat(201),
    }),
  ).rejects.toThrow("Location must be 200 characters or fewer");
});

test("a name is trimmed before it is saved", async () => {
  const { event, asAdmin } = await setUpEvent();

  await asAdmin.mutation(api.events.update, { eventId: event._id, name: "  Autumn Meetup  " });

  const updated = await asAdmin.query(api.events.getById, { eventId: event._id });

  expect(updated?.name).toBe("Autumn Meetup");
});

test("a blank name is rejected", async () => {
  const { event, asAdmin } = await setUpEvent();

  await expect(
    asAdmin.mutation(api.events.update, { eventId: event._id, name: "   " }),
  ).rejects.toThrow("Name is required");
});

test("create and duplicate reject a blank name", async () => {
  const { event, asAdmin } = await setUpEvent();

  await expect(asAdmin.mutation(api.events.create, { name: "   " })).rejects.toThrow(
    "Name is required",
  );
  await expect(
    asAdmin.mutation(api.events.duplicate, { eventId: event._id, name: "   " }),
  ).rejects.toThrow("Name is required");
});

test("a ticket price in fractional cents is rejected", async () => {
  const { event, asAdmin } = await setUpEvent();

  await expect(
    asAdmin.mutation(api.events.update, { eventId: event._id, ticketPriceCents: 1_250.5 }),
  ).rejects.toThrow("Enter the ticket price in whole cents");
});

test("an invalid contact email is rejected", async () => {
  const { event, asAdmin } = await setUpEvent();

  await expect(
    asAdmin.mutation(api.events.update, {
      eventId: event._id,
      contactEmail: "not-an-email",
    }),
  ).rejects.toThrow("Enter a valid contact email");
});

test("a contact email is trimmed before it is saved", async () => {
  const { event, asAdmin } = await setUpEvent();

  await asAdmin.mutation(api.events.update, {
    eventId: event._id,
    contactEmail: "  hello@example.com  ",
  });

  const updated = await asAdmin.query(api.events.getById, { eventId: event._id });

  expect(updated?.contactEmail).toBe("hello@example.com");
});

test("an end date before the start date is rejected", async () => {
  const { event, asAdmin } = await setUpEvent();

  await expect(
    asAdmin.mutation(api.events.update, {
      eventId: event._id,
      startDate: END_DATE,
      endDate: START_DATE,
    }),
  ).rejects.toThrow("End date can't be before the start date");
});

test("moving only the end date before the start date is rejected", async () => {
  const { t, event, asAdmin } = await setUpEvent();

  await seedEventFields(t, event._id, { startDate: START_DATE, endDate: END_DATE });

  await expect(
    asAdmin.mutation(api.events.update, {
      eventId: event._id,
      endDate: START_DATE - DAY_MS,
    }),
  ).rejects.toThrow("End date can't be before the start date");
});

test("moving only the start date after the end date is rejected", async () => {
  const { t, event, asAdmin } = await setUpEvent();

  await seedEventFields(t, event._id, { startDate: START_DATE, endDate: END_DATE });

  await expect(
    asAdmin.mutation(api.events.update, {
      eventId: event._id,
      startDate: END_DATE + DAY_MS,
    }),
  ).rejects.toThrow("End date can't be before the start date");
});

test("clearing the end date keeps the event on its start date", async () => {
  const { t, event, asAdmin } = await setUpEvent();

  await seedEventFields(t, event._id, { startDate: START_DATE, endDate: END_DATE });

  await asAdmin.mutation(api.events.update, { eventId: event._id, endDate: null });

  const updated = await asAdmin.query(api.events.getById, { eventId: event._id });

  expect(updated?.startDate).toBe(START_DATE);
  expect(updated?.endDate).toBeUndefined();
  expect(updated?.lastDaySort).toBe(START_DATE);
});

test("clearing the start date keeps the event on its end date", async () => {
  const { t, event, asAdmin } = await setUpEvent();

  await seedEventFields(t, event._id, { startDate: START_DATE, endDate: END_DATE });

  await asAdmin.mutation(api.events.update, { eventId: event._id, startDate: null });

  const updated = await asAdmin.query(api.events.getById, { eventId: event._id });

  expect(updated?.startDate).toBeUndefined();
  expect(updated?.endDate).toBe(END_DATE);
  expect(updated?.lastDaySort).toBe(END_DATE);
});

test("clearing both dates removes the event from dated listings", async () => {
  const { t, event, asAdmin } = await setUpEvent();

  await seedEventFields(t, event._id, { startDate: START_DATE, endDate: END_DATE });

  await asAdmin.mutation(api.events.update, {
    eventId: event._id,
    startDate: null,
    endDate: null,
  });

  const updated = await asAdmin.query(api.events.getById, { eventId: event._id });

  expect(updated?.startDate).toBeUndefined();
  expect(updated?.endDate).toBeUndefined();
  expect(updated?.lastDaySort).toBe(Number.MAX_SAFE_INTEGER);
});

test("clearing the contact email removes it", async () => {
  const { t, event, asAdmin } = await setUpEvent();

  await seedEventFields(t, event._id, { contactEmail: "hello@example.com" });

  await asAdmin.mutation(api.events.update, { eventId: event._id, contactEmail: null });

  const updated = await asAdmin.query(api.events.getById, { eventId: event._id });

  expect(updated?.contactEmail).toBeUndefined();
});

test("a preview link returns a draft event's public page", async () => {
  const { t, event, asAdmin } = await setUpEvent("draft");

  const token = await asAdmin.mutation(api.events.regeneratePreviewToken, {
    eventId: event._id,
  });

  const preview = await t.query(api.events.getPreview, { eventSlug: event.slug, token });

  expect(preview?.event.name).toBe("Test Event");
  expect(preview?.event.status).toBe("draft");
  expect(preview?.org.name).toBe("Test Organisation");
  expect(preview?.event.previewToken).toBeUndefined();
});

test("a new draft gets a working preview link without regeneration", async () => {
  const { t, asAdmin } = await setUpEvent("draft");

  const eventId = await asAdmin.mutation(api.events.create, { name: "Fresh Draft" });
  const created = await asAdmin.query(api.events.getById, { eventId });

  if (!created?.previewToken) throw new Error("Expected a new draft to have a preview token");

  const preview = await t.query(api.events.getPreview, {
    eventSlug: created.slug,
    token: created.previewToken,
  });

  expect(preview?.event.name).toBe("Fresh Draft");
  expect(preview?.event.status).toBe("draft");
});

test("an invalid preview token returns nothing", async () => {
  const { t, event, asAdmin } = await setUpEvent("draft");

  await asAdmin.mutation(api.events.regeneratePreviewToken, { eventId: event._id });

  const preview = await t.query(api.events.getPreview, {
    eventSlug: event.slug,
    token: "not-the-preview-token",
  });

  expect(preview).toBeNull();
});

test("a preview token only unlocks its own event", async () => {
  const { t, event, asAdmin } = await setUpEvent("draft");

  const other = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);

    return await insertEvent(ctx, { orgId: organization._id, status: "draft" });
  });

  const token = await asAdmin.mutation(api.events.regeneratePreviewToken, {
    eventId: event._id,
  });

  const preview = await t.query(api.events.getPreview, {
    eventSlug: other.slug,
    token,
  });

  expect(preview).toBeNull();
});

test("regenerating a preview link replaces the previous token", async () => {
  const { t, event, asAdmin } = await setUpEvent("draft");

  const first = await asAdmin.mutation(api.events.regeneratePreviewToken, {
    eventId: event._id,
  });

  const second = await asAdmin.mutation(api.events.regeneratePreviewToken, {
    eventId: event._id,
  });

  expect(second).not.toBe(first);
  expect(await t.query(api.events.getPreview, { eventSlug: event.slug, token: first })).toBeNull();
  expect(
    await t.query(api.events.getPreview, { eventSlug: event.slug, token: second }),
  ).not.toBeNull();
});

test("publishing an event turns off its preview link", async () => {
  const { t, event, asAdmin } = await setUpEvent("draft");

  const token = await asAdmin.mutation(api.events.regeneratePreviewToken, {
    eventId: event._id,
  });

  await asAdmin.mutation(api.events.setStatus, { eventId: event._id, status: "accepting" });

  const stored = await t.run(async (ctx) => await ctx.db.get("events", event._id));

  expect(stored?.previewToken).toBeUndefined();
  expect(await t.query(api.events.getPreview, { eventSlug: event.slug, token })).toBeNull();
});

test("only an admin can generate a preview link", async () => {
  const { t, event } = await setUpEvent("draft");

  await expect(
    t.mutation(api.events.regeneratePreviewToken, { eventId: event._id }),
  ).rejects.toThrow("You do not have access to this organisation");
});

test("a public event page never exposes a preview token", async () => {
  const { t, event } = await setUpEvent();

  await t.run(async (ctx) => {
    await ctx.db.patch("events", event._id, { previewToken: "stale-preview-token" });
  });

  const publicEvent = await t.query(api.events.getPublic, { eventSlug: event.slug });

  if (!publicEvent) throw new Error("Expected the public event page to load");

  expect("previewToken" in publicEvent.event).toBe(false);
});
