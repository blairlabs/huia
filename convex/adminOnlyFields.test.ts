/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import {
  insertAdmin,
  insertEvent,
  insertOrganization,
  insertRegistration,
} from "./test/lecternFixtures";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

async function setUpEventWithCountryField() {
  const t = convexTest(schema, modules);

  const { event, user, registrations } = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);
    const seededEvent = await insertEvent(ctx, { orgId: organization._id });
    const { user: seededAdmin } = await insertAdmin(ctx, organization._id);

    const first = await insertRegistration(ctx, {
      event: seededEvent,
      email: "parent@example.com",
    });

    const second = await insertRegistration(ctx, {
      event: seededEvent,
      email: "parent@example.com",
    });

    return {
      event: seededEvent,
      user: seededAdmin,
      registrations: [first.registration, second.registration],
    };
  });

  const asAdmin = t.withIdentity({ subject: user.subject });

  const countryFieldId = await asAdmin.mutation(api.participantFields.create, {
    eventId: event._id,
    label: "Country",
    type: "country",
    filledBy: "admin",
    required: true,
  });

  return { t, event, asAdmin, registrations, countryFieldId };
}

test("an admin-only field is never required and stays off the public registration form", async () => {
  const { t, event, countryFieldId } = await setUpEventWithCountryField();

  const field = await t.run(async (ctx) => ctx.db.get("participantFields", countryFieldId));
  const publicEvent = await t.query(api.events.getPublic, { eventSlug: event.slug });

  expect(field?.required).toBe(false);
  expect(publicEvent?.fields.map((item) => item._id)).not.toContain(countryFieldId);
});

test("a public registration cannot fill an admin-only field", async () => {
  const { t, event, countryFieldId } = await setUpEventWithCountryField();

  await t.mutation(api.registrations.register, {
    eventSlug: event.slug,
    attendeeName: "Ada",
    attendeeEmail: "ada@example.com",
    answers: { [countryFieldId]: "FR" },
  });

  const registration = await t.run(async (ctx) =>
    ctx.db
      .query("registrations")
      .withIndex("by_event_and_email", (q) =>
        q.eq("eventId", event._id).eq("attendeeEmail", "ada@example.com"),
      )
      .unique(),
  );

  expect(registration?.fieldValues[countryFieldId]).toBeUndefined();
});

test("a CSV update sets values per Registration ID, even when Registrations share an email", async () => {
  const { t, event, asAdmin, registrations, countryFieldId } = await setUpEventWithCountryField();
  const [first, second] = registrations;

  const result = await asAdmin.mutation(api.registrations.importFieldValues, {
    eventId: event._id,
    rows: [
      { rowNumber: 2, registrationId: first._id, answers: { [countryFieldId]: "NP" } },
      { rowNumber: 3, registrationId: second._id, answers: { [countryFieldId]: "BT" } },
    ],
  });

  const stored = await t.run(async (ctx) =>
    Promise.all([
      ctx.db.get("registrations", first._id),
      ctx.db.get("registrations", second._id),
      ctx.db.get("participantFields", countryFieldId),
    ]),
  );

  expect(result).toEqual({ imported: 2, failed: [] });
  expect(stored[0]?.fieldValues[countryFieldId]?.value).toBe("NP");
  expect(stored[1]?.fieldValues[countryFieldId]?.value).toBe("BT");
  expect(stored[2]?.answerCount).toBe(2);
});

test("a CSV update applies nothing when any row does not resolve", async () => {
  const { t, event, asAdmin, registrations, countryFieldId } = await setUpEventWithCountryField();
  const [first, second] = registrations;

  const result = await asAdmin.mutation(api.registrations.importFieldValues, {
    eventId: event._id,
    rows: [
      { rowNumber: 2, registrationId: first._id, answers: { [countryFieldId]: "NP" } },
      { rowNumber: 3, registrationId: "not-an-id", answers: { [countryFieldId]: "BT" } },
      { rowNumber: 4, registrationId: second._id, answers: { [countryFieldId]: "Atlantis" } },
    ],
  });

  const stored = await t.run(async (ctx) => ctx.db.get("registrations", first._id));

  expect(result.imported).toBe(0);
  expect(result.failed.map((failure) => failure.rowNumber)).toEqual([3, 4]);
  expect(stored?.fieldValues[countryFieldId]).toBeUndefined();
});

test("a CSV update rejects a Registration ID from another Event", async () => {
  const { t, asAdmin, registrations, countryFieldId } = await setUpEventWithCountryField();

  const otherEvent = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);

    return insertEvent(ctx, { orgId: organization._id });
  });

  await expect(
    asAdmin.mutation(api.registrations.importFieldValues, {
      eventId: otherEvent._id,
      rows: [
        { rowNumber: 2, registrationId: registrations[0]._id, answers: { [countryFieldId]: "NP" } },
      ],
    }),
  ).rejects.toThrow("You do not have access");
});

test("the public Ticket never returns Participant Field answers", async () => {
  const { t, event, asAdmin, registrations, countryFieldId } = await setUpEventWithCountryField();
  const [first] = registrations;

  await asAdmin.mutation(api.registrations.importFieldValues, {
    eventId: event._id,
    rows: [{ rowNumber: 2, registrationId: first._id, answers: { [countryFieldId]: "NP" } }],
  });

  const ticket = await t.run(async (ctx) =>
    ctx.db
      .query("tickets")
      .withIndex("by_registration", (q) => q.eq("registrationId", first._id))
      .unique(),
  );

  const publicTicket = await t.query(api.tickets.getByAccessToken, {
    accessToken: ticket?.accessToken ?? "",
  });

  expect(publicTicket?.registration).toEqual({
    attendeeName: first.attendeeName,
    attendeeEmail: first.attendeeEmail,
  });
});
