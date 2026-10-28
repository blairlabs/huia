/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { insertAdmin, insertEvent, insertOrganization } from "./test/lecternFixtures";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

const TOWN_HALL = {
  location: "Town Hall",
  latitude: -33.8688,
  longitude: 151.2093,
};

async function setUpEvent() {
  const t = convexTest(schema, modules);

  const { event, user } = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);
    const seededEvent = await insertEvent(ctx, { orgId: organization._id });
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
