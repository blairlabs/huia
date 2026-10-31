/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import schema from "./schema";
import {
  insertAdmin,
  insertEvent,
  insertOrganization,
  insertRegistration,
} from "./test/lecternFixtures";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

async function setUpEventWithFields() {
  const t = convexTest(schema, modules);

  const seeded = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);
    const event = await insertEvent(ctx, { orgId: organization._id });
    const { user } = await insertAdmin(ctx, organization._id);

    const insertField = async (
      key: string,
      type: Doc<"participantFields">["type"],
      options?: string[],
    ) =>
      ctx.db.insert("participantFields", {
        eventId: event._id,
        key,
        label: key,
        type,
        required: false,
        options,
        order: 0,
        answerCount: 0,
        updatedAt: Date.now(),
      });

    const checkboxId = await insertField("Photos", "checkbox");
    const textId = await insertField("Dietary", "text");
    const selectId = await insertField("Shirt", "select", ["S", "M"]);
    const { registration } = await insertRegistration(ctx, { event });

    return { event, user, registration, checkboxId, textId, selectId };
  });

  return { t, ...seeded, asAdmin: t.withIdentity({ subject: seeded.user.subject }) };
}

test("registering rejects an answer whose type does not match its Participant Field", async () => {
  const { t, event, checkboxId, textId } = await setUpEventWithFields();

  const base = {
    eventSlug: event.slug,
    attendeeName: "Ana Ngata",
    attendeeEmail: "ana@example.com",
  };

  await expect(
    t.mutation(api.registrations.register, { ...base, answers: { [checkboxId]: "yes" } }),
  ).rejects.toThrow("Photos must be a yes/no value");

  await expect(
    t.mutation(api.registrations.register, { ...base, answers: { [textId]: false } }),
  ).rejects.toThrow("Dietary must be text");
});

test("editing a Registration rejects an answer whose type does not match its Participant Field", async () => {
  const { registration, asAdmin, checkboxId, textId, selectId } = await setUpEventWithFields();

  const base = {
    registrationId: registration._id,
    attendeeName: registration.attendeeName,
    attendeeEmail: registration.attendeeEmail,
    checkedIn: false,
  };

  await expect(
    asAdmin.mutation(api.registrations.update, { ...base, answers: { [checkboxId]: "yes" } }),
  ).rejects.toThrow("Photos must be a yes/no value");

  await expect(
    asAdmin.mutation(api.registrations.update, { ...base, answers: { [textId]: false } }),
  ).rejects.toThrow("Dietary must be text");

  await expect(
    asAdmin.mutation(api.registrations.update, { ...base, answers: { [selectId]: "XL" } }),
  ).rejects.toThrow("Select a valid Shirt");

  await asAdmin.mutation(api.registrations.update, {
    ...base,
    answers: { [checkboxId]: true, [textId]: "None", [selectId]: "M" },
  });
});

test("select options cannot change once a Registration has answered the field", async () => {
  const { t, event, asAdmin } = await setUpEventWithFields();

  const fieldId = await asAdmin.mutation(api.participantFields.create, {
    eventId: event._id,
    label: "Size",
    type: "select",
    required: true,
    options: ["S", "M"],
  });

  await t.mutation(api.registrations.register, {
    eventSlug: event.slug,
    attendeeName: "Ana Ngata",
    attendeeEmail: "ana@example.com",
    answers: { [fieldId]: "S" },
  });

  await expect(
    asAdmin.mutation(api.participantFields.update, { fieldId, options: ["S", "M", "L"] }),
  ).rejects.toThrow("Cannot change field options after answers exist");

  await asAdmin.mutation(api.participantFields.update, { fieldId, label: "Shirt size" });
});

test("a select Participant Field needs at least one option", async () => {
  const { event, asAdmin } = await setUpEventWithFields();

  await expect(
    asAdmin.mutation(api.participantFields.create, {
      eventId: event._id,
      label: "Size",
      type: "select",
      required: false,
      options: [],
    }),
  ).rejects.toThrow("Add at least one option");

  await expect(
    asAdmin.mutation(api.participantFields.create, {
      eventId: event._id,
      label: "   ",
      type: "text",
      required: false,
    }),
  ).rejects.toThrow("Label is required");
});
