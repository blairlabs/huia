/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, onTestFinished, test, vi } from "vite-plus/test";
import { api, internal } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import schema from "@/convex/schema";
import { insertAdmin, insertEvent, insertOrganization } from "@/convex/test/huiaFixtures";
import { SLUG_MAX_LENGTH } from "@/convex/lib/slug";
import {
  EVENT_STATUSES,
  PUBLIC_EVENT_STATUSES,
  deriveEventLifecycle,
  eventStatusTransition,
  nextEventStatuses,
  type EventLifecycleEvent,
  type EventStatus,
} from "@/shared/event-status";
import type { TestConvexApp } from "@/convex/test/huiaFixtures";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

const LEGAL_TRANSITIONS = [
  ["draft", "waitlist", "publish-to-waitlist"],
  ["draft", "open", "publish-open"],
  ["waitlist", "open", "open-registrations"],
  ["open", "closed", "close-registrations"],
  ["closed", "open", "reopen-registrations"],
] as const satisfies ReadonlyArray<readonly [EventStatus, EventStatus, EventLifecycleEvent]>;

const TOWN_HALL = {
  location: "Town Hall",
  latitude: -33.8688,
  longitude: 151.2093,
};

const START_DATE = Date.UTC(2026, 10, 18);
const END_DATE = Date.UTC(2026, 10, 20);
const DAY_MS = 24 * 60 * 60 * 1000;

async function setUpEvent(status: Doc<"events">["status"] = "open") {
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
  t: TestConvexApp,
  eventId: Awaited<ReturnType<typeof setUpEvent>>["event"]["_id"],
  location: { location?: string; latitude?: number; longitude?: number },
) {
  await t.run(async (ctx) => {
    await ctx.db.patch("events", eventId, location);
  });
}

async function seedEventFields(
  t: TestConvexApp,
  eventId: Awaited<ReturnType<typeof setUpEvent>>["event"]["_id"],
  fields: Partial<
    Pick<Doc<"events">, "startDate" | "endDate" | "startTime" | "endTime" | "contactEmail">
  >,
) {
  await t.run(async (ctx) => {
    await ctx.db.patch("events", eventId, fields);
  });
}

test("location: null clears the label and its coordinates together", async () => {
  const { t, event, asAdmin } = await setUpEvent();

  await seedLocation(t, event._id, TOWN_HALL);

  await asAdmin.mutation(api.events.edit.update, { eventId: event._id, location: null });

  const updated = await asAdmin.query(api.events.queries.getById, { eventId: event._id });

  expect(updated?.location).toBeUndefined();
  expect(updated?.latitude).toBeUndefined();
  expect(updated?.longitude).toBeUndefined();
});

test("a label with coordinates persists both", async () => {
  const { event, asAdmin } = await setUpEvent();

  await asAdmin.mutation(api.events.edit.update, {
    eventId: event._id,
    location: "  Town Hall  ",
    latitude: TOWN_HALL.latitude,
    longitude: TOWN_HALL.longitude,
  });

  const updated = await asAdmin.query(api.events.queries.getById, { eventId: event._id });

  expect(updated?.location).toBe("Town Hall");
  expect(updated?.latitude).toBe(TOWN_HALL.latitude);
  expect(updated?.longitude).toBe(TOWN_HALL.longitude);
});

test("one coordinate without the other is rejected", async () => {
  const { event, asAdmin } = await setUpEvent();

  await expect(
    asAdmin.mutation(api.events.edit.update, {
      eventId: event._id,
      location: "Town Hall",
      latitude: TOWN_HALL.latitude,
    }),
  ).rejects.toThrow("A map pin needs both a latitude and a longitude");
});

test("out-of-range coordinates are rejected", async () => {
  const { event, asAdmin } = await setUpEvent();

  await expect(
    asAdmin.mutation(api.events.edit.update, {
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
    asAdmin.mutation(api.events.edit.update, {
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
    asAdmin.mutation(api.events.edit.update, {
      eventId: event._id,
      latitude: TOWN_HALL.latitude,
      longitude: TOWN_HALL.longitude,
    }),
  ).rejects.toThrow("Add a location name for the map pin");

  const updated = await asAdmin.query(api.events.queries.getById, { eventId: event._id });

  expect(updated?.latitude).toBeUndefined();
  expect(updated?.longitude).toBeUndefined();
});

test("a changed label without coordinates clears the old coordinates", async () => {
  const { t, event, asAdmin } = await setUpEvent();

  await seedLocation(t, event._id, TOWN_HALL);

  await asAdmin.mutation(api.events.edit.update, { eventId: event._id, location: "Town Library" });

  const updated = await asAdmin.query(api.events.queries.getById, { eventId: event._id });

  expect(updated?.location).toBe("Town Library");
  expect(updated?.latitude).toBeUndefined();
  expect(updated?.longitude).toBeUndefined();
});

test("a same-label update without coordinates keeps the coordinates", async () => {
  const { t, event, asAdmin } = await setUpEvent();

  await seedLocation(t, event._id, TOWN_HALL);

  await asAdmin.mutation(api.events.edit.update, { eventId: event._id, location: "  Town Hall  " });

  const updated = await asAdmin.query(api.events.queries.getById, { eventId: event._id });

  expect(updated?.location).toBe("Town Hall");
  expect(updated?.latitude).toBe(TOWN_HALL.latitude);
  expect(updated?.longitude).toBe(TOWN_HALL.longitude);
});

test("a location label over the character cap is rejected", async () => {
  const { event, asAdmin } = await setUpEvent();

  await expect(
    asAdmin.mutation(api.events.edit.update, {
      eventId: event._id,
      location: "a".repeat(201),
    }),
  ).rejects.toThrow("Location must be 200 characters or fewer");
});

test("a name is trimmed before it is saved", async () => {
  const { event, asAdmin } = await setUpEvent();

  await asAdmin.mutation(api.events.edit.update, { eventId: event._id, name: "  Autumn Meetup  " });

  const updated = await asAdmin.query(api.events.queries.getById, { eventId: event._id });

  expect(updated?.name).toBe("Autumn Meetup");
});

test("a blank name is rejected", async () => {
  const { event, asAdmin } = await setUpEvent();

  await expect(
    asAdmin.mutation(api.events.edit.update, { eventId: event._id, name: "   " }),
  ).rejects.toThrow("Name is required");
});

test("create and duplicate reject a blank name", async () => {
  const { event, asAdmin } = await setUpEvent();

  await expect(asAdmin.mutation(api.events.edit.create, { name: "   " })).rejects.toThrow(
    "Name is required",
  );
  await expect(
    asAdmin.mutation(api.events.edit.duplicate, { eventId: event._id, name: "   " }),
  ).rejects.toThrow("Name is required");
});

test("a slug another event uses is rejected with a free suggestion", async () => {
  const { t, event, asAdmin } = await setUpEvent();

  await t.run(async (ctx) => {
    await ctx.db.patch("events", event._id, { slug: "summer-meetup" });
    await insertEvent(ctx, { orgId: event.orgId, slug: "launch-night" });
  });

  await expect(
    asAdmin.mutation(api.events.edit.update, { eventId: event._id, slug: "launch-night" }),
  ).rejects.toThrow("launch-night is taken by another Event; launch-night-2 is free");

  const updated = await asAdmin.query(api.events.queries.getById, { eventId: event._id });

  expect(updated?.slug).toBe("summer-meetup");
});

test("a reserved slug is rejected with a free suggestion", async () => {
  const { t, event, asAdmin } = await setUpEvent();

  await t.run(async (ctx) => {
    await ctx.db.patch("events", event._id, { slug: "summer-meetup" });
  });

  await expect(
    asAdmin.mutation(api.events.edit.update, { eventId: event._id, slug: "home" }),
  ).rejects.toThrow("home is reserved; home-event is free");

  const updated = await asAdmin.query(api.events.queries.getById, { eventId: event._id });

  expect(updated?.slug).toBe("summer-meetup");
});

test("an event keeps its own slug when it is saved unchanged", async () => {
  const { t, event, asAdmin } = await setUpEvent();

  await t.run(async (ctx) => {
    await ctx.db.patch("events", event._id, { slug: "summer-meetup" });
  });

  await asAdmin.mutation(api.events.edit.update, {
    eventId: event._id,
    slug: "Summer Meetup ",
  });

  const updated = await asAdmin.query(api.events.queries.getById, { eventId: event._id });

  expect(updated?.slug).toBe("summer-meetup");
});

test("an event with a long suffixed slug saves other fields when its slug is sent back", async () => {
  const { t, asAdmin } = await setUpEvent();
  const name = "Wellington Regional Community Gardens Trust Annual General Meeting";

  await asAdmin.mutation(api.events.edit.create, { name });
  const secondId = await asAdmin.mutation(api.events.edit.create, { name });
  const second = await t.run(async (ctx) => await ctx.db.get("events", secondId));

  expect(second?.slug.length).toBeGreaterThan(SLUG_MAX_LENGTH);

  await asAdmin.mutation(api.events.edit.update, {
    eventId: secondId,
    slug: second?.slug,
    name: "Gardens Trust AGM",
  });

  const updated = await asAdmin.query(api.events.queries.getById, { eventId: secondId });

  expect(updated).toMatchObject({ name: "Gardens Trust AGM", slug: second?.slug });
});

test("the free slug suggested for a long taken slug can be saved", async () => {
  const { t, event, asAdmin } = await setUpEvent();
  const takenSlug = "wellington-regional-community-garden-trust-annual-general-me";

  expect(takenSlug).toHaveLength(SLUG_MAX_LENGTH);

  await t.run(async (ctx) => {
    await insertEvent(ctx, { orgId: event.orgId, slug: takenSlug });
  });

  const suggestion = "wellington-regional-community-garden-trust-annual-general-2";

  await expect(
    asAdmin.mutation(api.events.edit.update, { eventId: event._id, slug: takenSlug }),
  ).rejects.toThrow(`${takenSlug} is taken by another Event; ${suggestion} is free`);

  await asAdmin.mutation(api.events.edit.update, { eventId: event._id, slug: suggestion });

  const updated = await asAdmin.query(api.events.queries.getById, { eventId: event._id });

  expect(updated?.slug).toBe(suggestion);
});

test("creating an event still auto-suffixes a slug another event uses", async () => {
  const { t, asAdmin } = await setUpEvent();

  const firstId = await asAdmin.mutation(api.events.edit.create, { name: "Launch Night" });
  const secondId = await asAdmin.mutation(api.events.edit.create, { name: "Launch Night" });

  const slugs = await t.run(async (ctx) => ({
    first: (await ctx.db.get("events", firstId))?.slug,
    second: (await ctx.db.get("events", secondId))?.slug,
  }));

  expect(slugs).toEqual({ first: "launch-night", second: "launch-night-2" });
});

test("a ticket price in fractional cents is rejected", async () => {
  const { event, asAdmin } = await setUpEvent();

  await expect(
    asAdmin.mutation(api.events.edit.update, { eventId: event._id, ticketPriceCents: 1_250.5 }),
  ).rejects.toThrow("Enter the ticket price in whole cents");
});

test("an invalid contact email is rejected", async () => {
  const { event, asAdmin } = await setUpEvent();

  await expect(
    asAdmin.mutation(api.events.edit.update, {
      eventId: event._id,
      contactEmail: "not-an-email",
    }),
  ).rejects.toThrow("Enter a valid contact email");
});

test("a contact email is trimmed before it is saved", async () => {
  const { event, asAdmin } = await setUpEvent();

  await asAdmin.mutation(api.events.edit.update, {
    eventId: event._id,
    contactEmail: "  hello@example.com  ",
  });

  const updated = await asAdmin.query(api.events.queries.getById, { eventId: event._id });

  expect(updated?.contactEmail).toBe("hello@example.com");
});

test("an end date before the start date is rejected", async () => {
  const { event, asAdmin } = await setUpEvent();

  await expect(
    asAdmin.mutation(api.events.edit.update, {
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
    asAdmin.mutation(api.events.edit.update, {
      eventId: event._id,
      endDate: START_DATE - DAY_MS,
    }),
  ).rejects.toThrow("End date can't be before the start date");
});

test("moving only the start date after the end date is rejected", async () => {
  const { t, event, asAdmin } = await setUpEvent();

  await seedEventFields(t, event._id, { startDate: START_DATE, endDate: END_DATE });

  await expect(
    asAdmin.mutation(api.events.edit.update, {
      eventId: event._id,
      startDate: END_DATE + DAY_MS,
    }),
  ).rejects.toThrow("Start date can't be after the end date");
});

test("clearing the end date keeps the event on its start date", async () => {
  const { t, event, asAdmin } = await setUpEvent();

  await seedEventFields(t, event._id, { startDate: START_DATE, endDate: END_DATE });

  await asAdmin.mutation(api.events.edit.update, { eventId: event._id, endDate: null });

  const updated = await asAdmin.query(api.events.queries.getById, { eventId: event._id });

  expect(updated?.startDate).toBe(START_DATE);
  expect(updated?.endDate).toBeUndefined();
  expect(updated?.lastDaySort).toBe(START_DATE);
});

test("clearing the start date keeps the event on its end date", async () => {
  const { t, event, asAdmin } = await setUpEvent();

  await seedEventFields(t, event._id, { startDate: START_DATE, endDate: END_DATE });

  await asAdmin.mutation(api.events.edit.update, { eventId: event._id, startDate: null });

  const updated = await asAdmin.query(api.events.queries.getById, { eventId: event._id });

  expect(updated?.startDate).toBeUndefined();
  expect(updated?.endDate).toBe(END_DATE);
  expect(updated?.lastDaySort).toBe(END_DATE);
});

test("clearing both dates removes the event from dated listings", async () => {
  const { t, event, asAdmin } = await setUpEvent();

  await seedEventFields(t, event._id, { startDate: START_DATE, endDate: END_DATE });

  await asAdmin.mutation(api.events.edit.update, {
    eventId: event._id,
    startDate: null,
    endDate: null,
  });

  const updated = await asAdmin.query(api.events.queries.getById, { eventId: event._id });

  expect(updated?.startDate).toBeUndefined();
  expect(updated?.endDate).toBeUndefined();
  expect(updated?.lastDaySort).toBe(Number.MAX_SAFE_INTEGER);
});

const SEVEN_PM = 19 * 60;
const TWO_AM = 2 * 60;

test("a timed Event can end after midnight on a later day", async () => {
  const { t, event, asAdmin } = await setUpEvent();

  await seedEventFields(t, event._id, { startDate: START_DATE, startTime: SEVEN_PM });

  await asAdmin.mutation(api.events.edit.update, {
    eventId: event._id,
    endDate: START_DATE + DAY_MS,
    endTime: TWO_AM,
  });

  const updated = await asAdmin.query(api.events.queries.getById, { eventId: event._id });

  expect(updated?.startTime).toBe(SEVEN_PM);
  expect(updated?.endTime).toBe(TWO_AM);
  expect(updated?.lastDaySort).toBe(START_DATE + DAY_MS);
});

test("an end time before the start time on the same day is rejected", async () => {
  const { t, event, asAdmin } = await setUpEvent();

  await seedEventFields(t, event._id, { startDate: START_DATE, startTime: SEVEN_PM });

  await expect(
    asAdmin.mutation(api.events.edit.update, { eventId: event._id, endTime: TWO_AM }),
  ).rejects.toThrow("End time must be after the start time");
});

test("a start time needs a start date", async () => {
  const { event, asAdmin } = await setUpEvent();

  await expect(
    asAdmin.mutation(api.events.edit.update, { eventId: event._id, startTime: SEVEN_PM }),
  ).rejects.toThrow("Set a start date before a start time");
});

test("clearing the start time makes the Event all-day again", async () => {
  const { t, event, asAdmin } = await setUpEvent();

  await seedEventFields(t, event._id, {
    startDate: START_DATE,
    startTime: SEVEN_PM,
    endTime: SEVEN_PM + 60,
  });

  await asAdmin.mutation(api.events.edit.update, { eventId: event._id, startTime: null });

  const updated = await asAdmin.query(api.events.queries.getById, { eventId: event._id });

  expect(updated?.startDate).toBe(START_DATE);
  expect(updated?.startTime).toBeUndefined();
  expect(updated?.endTime).toBeUndefined();
});

test("clearing the start date clears its times", async () => {
  const { t, event, asAdmin } = await setUpEvent();

  await seedEventFields(t, event._id, { startDate: START_DATE, startTime: SEVEN_PM });

  await asAdmin.mutation(api.events.edit.update, { eventId: event._id, startDate: null });

  const updated = await asAdmin.query(api.events.queries.getById, { eventId: event._id });

  expect(updated?.startTime).toBeUndefined();
});

test("clearing the contact email removes it", async () => {
  const { t, event, asAdmin } = await setUpEvent();

  await seedEventFields(t, event._id, { contactEmail: "hello@example.com" });

  await asAdmin.mutation(api.events.edit.update, { eventId: event._id, contactEmail: null });

  const updated = await asAdmin.query(api.events.queries.getById, { eventId: event._id });

  expect(updated?.contactEmail).toBeUndefined();
});

test("a preview link returns a draft event's public page", async () => {
  const { t, event, asAdmin } = await setUpEvent("draft");

  const token = await asAdmin.mutation(api.events.edit.regeneratePreviewToken, {
    eventId: event._id,
  });

  const preview = await t.query(api.events.queries.getPreview, { eventSlug: event.slug, token });

  expect(preview?.event.name).toBe("Test Event");
  expect(preview?.event.status).toBe("draft");
  expect(preview?.org.name).toBe("Test Organisation");
  expect(preview?.event).not.toHaveProperty("previewToken");
  expect(preview?.event).not.toHaveProperty("checkInSessions");
  expect(preview?.event).not.toHaveProperty("activeCheckInSessionId");
});

test("a new draft gets a working preview link without regeneration", async () => {
  const { t, asAdmin } = await setUpEvent("draft");

  const eventId = await asAdmin.mutation(api.events.edit.create, { name: "Fresh Draft" });
  const created = await asAdmin.query(api.events.queries.getById, { eventId });

  if (!created?.previewToken) throw new Error("Expected a new draft to have a preview token");

  const preview = await t.query(api.events.queries.getPreview, {
    eventSlug: created.slug,
    token: created.previewToken,
  });

  expect(preview?.event.name).toBe("Fresh Draft");
  expect(preview?.event.status).toBe("draft");
});

test("an invalid preview token returns nothing", async () => {
  const { t, event, asAdmin } = await setUpEvent("draft");

  await asAdmin.mutation(api.events.edit.regeneratePreviewToken, { eventId: event._id });

  const preview = await t.query(api.events.queries.getPreview, {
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

  const token = await asAdmin.mutation(api.events.edit.regeneratePreviewToken, {
    eventId: event._id,
  });

  const preview = await t.query(api.events.queries.getPreview, {
    eventSlug: other.slug,
    token,
  });

  expect(preview).toBeNull();
});

test("regenerating a preview link replaces the previous token", async () => {
  const { t, event, asAdmin } = await setUpEvent("draft");

  const first = await asAdmin.mutation(api.events.edit.regeneratePreviewToken, {
    eventId: event._id,
  });

  const second = await asAdmin.mutation(api.events.edit.regeneratePreviewToken, {
    eventId: event._id,
  });

  expect(second).not.toBe(first);
  expect(
    await t.query(api.events.queries.getPreview, { eventSlug: event.slug, token: first }),
  ).toBeNull();
  expect(
    await t.query(api.events.queries.getPreview, { eventSlug: event.slug, token: second }),
  ).not.toBeNull();
});

test("publishing an event turns off its preview link", async () => {
  const { t, event, asAdmin } = await setUpEvent("draft");

  const token = await asAdmin.mutation(api.events.edit.regeneratePreviewToken, {
    eventId: event._id,
  });

  await asAdmin.mutation(api.events.lifecycle.setStatus, {
    eventId: event._id,
    from: "draft",
    status: "open",
  });

  const stored = await t.run(async (ctx) => await ctx.db.get("events", event._id));

  expect(stored?.previewToken).toBeUndefined();
  expect(await t.query(api.events.queries.getPreview, { eventSlug: event.slug, token })).toBeNull();
});

test("only an admin can generate a preview link", async () => {
  const { t, event } = await setUpEvent("draft");

  await expect(
    t.mutation(api.events.edit.regeneratePreviewToken, { eventId: event._id }),
  ).rejects.toThrow("You do not have access to this organisation");
});

test("a public event page never exposes a preview token", async () => {
  const { t, event } = await setUpEvent();

  await t.run(async (ctx) => {
    await ctx.db.patch("events", event._id, { previewToken: "stale-preview-token" });
  });

  const publicEvent = await t.query(api.events.queries.getPublic, { eventSlug: event.slug });

  if (!publicEvent) throw new Error("Expected the public event page to load");

  expect("previewToken" in publicEvent.event).toBe(false);
});

test("the status machine names every legal transition", () => {
  for (const [from, to, event] of LEGAL_TRANSITIONS) {
    expect(eventStatusTransition(from, to)).toEqual({ kind: "transition", from, to, event });
  }
});

test("every status pair the transition table omits is illegal", () => {
  for (const from of EVENT_STATUSES) {
    for (const to of EVENT_STATUSES) {
      if (from === to) continue;

      const legal = LEGAL_TRANSITIONS.some(
        ([legalFrom, legalTo]) => legalFrom === from && legalTo === to,
      );

      if (legal) continue;

      expect(eventStatusTransition(from, to)).toEqual({ kind: "illegal", from, to });
    }
  }
});

test("the status machine marks a move to the same status as unchanged", () => {
  for (const status of EVENT_STATUSES) {
    expect(eventStatusTransition(status, status)).toEqual({ kind: "unchanged", status });
  }
});

test("the status editor offers the current status and the ones it can move to", () => {
  expect(nextEventStatuses("draft")).toEqual(["waitlist", "open"]);
  expect(nextEventStatuses("waitlist")).toEqual(["open"]);
  expect(nextEventStatuses("open")).toEqual(["closed"]);
  expect(nextEventStatuses("closed")).toEqual(["open"]);
});

test("the lifecycle derives public visibility and the preview link from the status", () => {
  expect(deriveEventLifecycle("draft")).toEqual({
    status: "draft",
    isPublic: false,
    previewLinkAvailable: true,
  });

  for (const status of PUBLIC_EVENT_STATUSES) {
    expect(deriveEventLifecycle(status)).toEqual({
      status,
      isPublic: true,
      previewLinkAvailable: false,
    });
  }
});

test("a new Event starts as a Draft with a preview link and no public visibility", async () => {
  const { t, asAdmin } = await setUpEvent("draft");

  const eventId = await asAdmin.mutation(api.events.edit.create, { name: "Fresh Draft" });
  const created = await t.run(async (ctx) => await ctx.db.get("events", eventId));

  if (!created) throw new Error("Expected the new event to exist");

  expect(created.status).toBe("draft");
  expect(created.isPublic).toBe(false);
  expect(created.previewToken).toBeTruthy();
});

test("setting the status an Event already has fails and leaves it untouched", async () => {
  for (const status of EVENT_STATUSES) {
    const { t, event, asAdmin } = await setUpEvent(status);

    const before = await t.run(async (ctx) => await ctx.db.get("events", event._id));

    await expect(
      asAdmin.mutation(api.events.lifecycle.setStatus, {
        eventId: event._id,
        from: status,
        status,
      }),
    ).rejects.toThrow(`Event is already ${status}`);

    const after = await t.run(async (ctx) => await ctx.db.get("events", event._id));

    if (!before || !after) throw new Error("Expected the event to exist");

    expect(after.status).toBe(status);
    expect(after.previewToken).toBe(before.previewToken);
    expect(after.updatedAt).toBe(before.updatedAt);
  }
});

test("every legal status transition succeeds through setStatus", async () => {
  for (const [from, to] of LEGAL_TRANSITIONS) {
    const { t, event, asAdmin } = await setUpEvent(from);

    await asAdmin.mutation(api.events.lifecycle.setStatus, {
      eventId: event._id,
      from,
      status: to,
    });

    const stored = await t.run(async (ctx) => await ctx.db.get("events", event._id));

    expect(stored?.status).toBe(to);
  }
});

test("publishing a Draft makes it public and retires its preview link", async () => {
  const { t, event, asAdmin } = await setUpEvent("draft");

  const token = await asAdmin.mutation(api.events.edit.regeneratePreviewToken, {
    eventId: event._id,
  });

  await asAdmin.mutation(api.events.lifecycle.setStatus, {
    eventId: event._id,
    from: "draft",
    status: "waitlist",
  });

  const stored = await t.run(async (ctx) => await ctx.db.get("events", event._id));

  if (!stored) throw new Error("Expected the event to exist");

  expect(stored.status).toBe("waitlist");
  expect(stored.isPublic).toBe(true);
  expect(stored.previewToken).toBeUndefined();
  expect(await t.query(api.events.queries.getPreview, { eventSlug: event.slug, token })).toBeNull();
});

test("a status change the transition table omits is rejected", async () => {
  const { event, asAdmin } = await setUpEvent("closed");

  await expect(
    asAdmin.mutation(api.events.lifecycle.setStatus, {
      eventId: event._id,
      from: "closed",
      status: "waitlist",
    }),
  ).rejects.toThrow("Cannot change event status from closed to waitlist");
});

test("a status change made from a status the Event has since left is rejected", async () => {
  const { t, event, asAdmin } = await setUpEvent("waitlist");

  await expect(
    asAdmin.mutation(api.events.lifecycle.setStatus, {
      eventId: event._id,
      from: "draft",
      status: "open",
    }),
  ).rejects.toThrow("This event's status has changed. Check its new status and try again.");

  const stored = await t.run(async (ctx) => await ctx.db.get("events", event._id));

  expect(stored?.status).toBe("waitlist");
  expect(stored?.updatedAt).toBe(event.updatedAt);
});

test("a status change made from the Event's current status applies", async () => {
  const { t, event, asAdmin } = await setUpEvent("waitlist");

  await asAdmin.mutation(api.events.lifecycle.setStatus, {
    eventId: event._id,
    from: "waitlist",
    status: "open",
  });

  const stored = await t.run(async (ctx) => await ctx.db.get("events", event._id));

  expect(stored?.status).toBe("open");
});

test("a stored Event whose visibility disagrees with its status is rejected", async () => {
  const { t, event, asAdmin } = await setUpEvent("draft");

  await t.run(async (ctx) => {
    await ctx.db.patch("events", event._id, { isPublic: true });
  });

  await expect(
    asAdmin.mutation(api.events.lifecycle.setStatus, {
      eventId: event._id,
      from: "draft",
      status: "open",
    }),
  ).rejects.toThrow("Event visibility does not match its status");
});

test("a stored Event that is not a Draft cannot keep a preview link", async () => {
  const { t, event, asAdmin } = await setUpEvent("open");

  await t.run(async (ctx) => {
    await ctx.db.patch("events", event._id, { previewToken: "stale-preview-token" });
  });

  await expect(
    asAdmin.mutation(api.events.lifecycle.setStatus, {
      eventId: event._id,
      from: "open",
      status: "closed",
    }),
  ).rejects.toThrow("Only a draft can have a preview link");
});

test("publishing a Draft stamps publishedAt once, and opening registrations later keeps it", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T09:00:00Z"));
  onTestFinished(() => {
    vi.useRealTimers();
  });

  const { t, event, asAdmin } = await setUpEvent("draft");

  await asAdmin.mutation(api.events.lifecycle.setStatus, {
    eventId: event._id,
    from: "draft",
    status: "waitlist",
  });

  const published = await t.run(async (ctx) => await ctx.db.get("events", event._id));

  vi.setSystemTime(new Date("2026-12-02T09:00:00Z"));

  await asAdmin.mutation(api.events.lifecycle.setStatus, {
    eventId: event._id,
    from: "waitlist",
    status: "open",
  });

  const opened = await t.run(async (ctx) => await ctx.db.get("events", event._id));

  if (!published || !opened) throw new Error("Expected the event to exist");

  expect(published.publishedAt).toBe(Date.parse("2026-12-01T09:00:00Z"));
  expect(opened.publishedAt).toBe(published.publishedAt);
});

test("a start or end date that isn't UTC midnight is rejected", async () => {
  const { t, event, asAdmin } = await setUpEvent();

  await expect(
    asAdmin.mutation(api.events.edit.update, {
      eventId: event._id,
      startDate: START_DATE + 12 * 60 * 60 * 1000,
    }),
  ).rejects.toThrow("startDate must be a calendar day at UTC midnight");

  await expect(
    asAdmin.mutation(api.events.edit.update, { eventId: event._id, endDate: END_DATE + 1 }),
  ).rejects.toThrow("endDate must be a calendar day at UTC midnight");

  await asAdmin.mutation(api.events.edit.update, {
    eventId: event._id,
    startDate: START_DATE,
    endDate: END_DATE,
  });

  const saved = await t.run(async (ctx) => await ctx.db.get("events", event._id));

  expect(saved).toMatchObject({ startDate: START_DATE, endDate: END_DATE });
});

test("countNonMidnightScheduleDates counts the legacy Events normalizeMidnightScheduleDates fixes once, without writing", async () => {
  const { t, event } = await setUpEvent();
  const noonUtc = Date.UTC(2027, 2, 20, 12);

  await seedEventFields(t, event._id, {
    startDate: noonUtc,
    endDate: noonUtc,
    startTime: 1080,
    endTime: undefined,
  });

  const count = internal.events.edit.countNonMidnightScheduleDates;
  const migrate = internal.events.edit.normalizeMidnightScheduleDates;

  expect(await t.query(count, {})).toEqual({ needsFixing: 1, scanned: 1, continueCursor: null });
  expect(await t.query(count, {})).toEqual({ needsFixing: 1, scanned: 1, continueCursor: null });
  expect(await t.mutation(migrate, {})).toEqual({ scanned: 1, fixed: 1 });

  const normalized = await t.run(async (ctx) => await ctx.db.get("events", event._id));

  expect(normalized).toMatchObject({
    startDate: Date.UTC(2027, 2, 21),
    endDate: Date.UTC(2027, 2, 21),
    startTime: 360,
    lastDaySort: Date.UTC(2027, 2, 21),
  });
  expect(normalized?.endTime).toBeUndefined();

  expect(await t.query(count, {})).toEqual({ needsFixing: 0, scanned: 1, continueCursor: null });
  expect(await t.mutation(migrate, {})).toEqual({ scanned: 1, fixed: 0 });
});
