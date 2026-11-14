/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { expect, test, vi } from "vitest";
import { api, internal } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import schema from "@/convex/schema";
import {
  insertAdmin,
  insertEvent,
  insertOrganization,
  insertRegistration,
  nextSubmissionKey,
} from "@/convex/test/lecternFixtures";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

async function setUpEventWithFields({ ticketPriceCents = 0 } = {}) {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);

  const seeded = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);
    const event = await insertEvent(ctx, { orgId: organization._id, ticketPriceCents });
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

test("importing a Registration reports an answer whose type does not match its Participant Field", async () => {
  const { event, asAdmin, checkboxId, textId } = await setUpEventWithFields();

  const result = await asAdmin.mutation(api.registrations.importBatch, {
    eventId: event._id,
    sendConfirmationEmails: false,
    rows: [
      {
        rowNumber: 2,
        attendeeName: "Ana Ngata",
        attendeeEmail: "ana@example.com",
        answers: { [checkboxId]: "yes" },
      },
      {
        rowNumber: 3,
        attendeeName: "Bea Ngata",
        attendeeEmail: "bea@example.com",
        answers: { [textId]: "None" },
      },
    ],
  });

  expect(result.imported).toBe(1);
  expect(result.failed).toEqual([
    { rowNumber: 2, email: "ana@example.com", reason: "Photos must be a yes/no value" },
  ]);
});

test("a paid checkout rejects an answer whose type does not match its Participant Field", async () => {
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_fixture");
  const { t, event, checkboxId } = await setUpEventWithFields({ ticketPriceCents: 2_500 });

  await expect(
    t.mutation(internal.checkouts.lifecycle.prepare, {
      eventSlug: event.slug,
      attendeeName: "Ana Ngata",
      attendeeEmail: "ana@example.com",
      answers: { [checkboxId]: "yes" },
      submissionKey: nextSubmissionKey(),
    }),
  ).rejects.toThrow("Photos must be a yes/no value");
  vi.unstubAllEnvs();
});

test("select options cannot change while a paid checkout holds an answer", async () => {
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_fixture");
  const { t, event, asAdmin, selectId } = await setUpEventWithFields({ ticketPriceCents: 2_500 });

  const prepared = await t.mutation(internal.checkouts.lifecycle.prepare, {
    eventSlug: event.slug,
    attendeeName: "Ana Ngata",
    attendeeEmail: "ana@example.com",
    answers: { [selectId]: "S" },
    submissionKey: nextSubmissionKey(),
  });

  expect(prepared.kind).toBe("paid");

  const fields = await asAdmin.query(api.participantFields.listForEvent, { eventId: event._id });
  expect(fields.find((field) => field._id === selectId)?.hasAnswers).toBe(true);

  await expect(
    asAdmin.mutation(api.participantFields.update, { fieldId: selectId, options: ["M", "L"] }),
  ).rejects.toThrow("Cannot change field options after answers exist");
  vi.unstubAllEnvs();
});
