/// <reference types="vite/client" />
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { api, internal } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import schema from "@/convex/schema";
import {
  insertAdmin,
  insertEvent,
  insertOrganization,
  insertRegistration,
  joinWaitlistVerified,
  nextSubmissionKey,
  registerVerified,
  prepareVerified,
} from "@/convex/test/huiaFixtures.testHelper";
import type { TestConvexApp } from "@/convex/test/huiaFixtures.testHelper";
import {
  MAX_PARTICIPANT_FIELD_OPTIONS_TOTAL,
  PARTICIPANT_ANSWER_MAX_CHARS,
  PARTICIPANT_ANSWERS_TOTAL_MAX_CHARS,
  PERSON_NAME_MAX_CHARS,
} from "@/shared/limits";
import { SELECT_OPTIONS_REQUIRED_MESSAGE } from "@/shared/participant-fields";
import {
  PARTICIPANT_ANSWERS_TOTAL_MESSAGE,
  participantAnswersSchema,
  validateParticipantAnswers,
} from "@/shared/participant-answers";
import type { ParticipantAnswerInput } from "@/shared/participant-answers";
import { isPhoneAnswer, phoneInputFromStored } from "@/shared/phone";
import { z } from "zod";
import { confirmRegistration } from "@/convex/lib/registrations";
import { itemAt } from "@/shared/item-at-test-helper";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

afterEach(() => {
  vi.unstubAllEnvs();
});

const SHIRT_OPTIONS = [
  { id: "s", label: "S" },
  { id: "m", label: "M" },
  { id: "l", label: "L" },
];

function shirt(option: "s" | "m" | "l") {
  return { optionId: option, label: option.toUpperCase() };
}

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
      options?: { id: string; label: string }[],
    ) =>
      await ctx.db.insert("participantFields", {
        eventId: event._id,
        key,
        label: key,
        type,
        required: false,
        options,
        order: 0,
        answerCount: 0,
        optionAnswerCounts: {},
        optionsRevision: 0,
        updatedAt: Date.now(),
      });

    const checkboxId = await insertField("Photos", "checkbox");
    const textId = await insertField("Dietary", "text");
    const selectId = await insertField("Shirt", "select", SHIRT_OPTIONS);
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

  await expect(registerVerified(t, { ...base, answers: { [checkboxId]: "yes" } })).rejects.toThrow(
    "Photos must be a yes/no value",
  );

  await expect(registerVerified(t, { ...base, answers: { [textId]: false } })).rejects.toThrow(
    "Dietary must be text",
  );
});

test("editing a Registration moves each Participant Field's answer counts from the old answer to the new one", async () => {
  const { t, registration, asAdmin, textId, selectId } = await setUpEventWithFields();

  const answerWith = async (answers: Record<string, ParticipantAnswerInput>) => {
    await asAdmin.mutation(api.registrations.update, {
      registrationId: registration._id,
      attendeeName: registration.attendeeName,
      attendeeEmail: registration.attendeeEmail,
      checkedIn: false,
      answers,
    });

    return await t.run(async (ctx) => {
      const text = await ctx.db.get("participantFields", textId);
      const select = await ctx.db.get("participantFields", selectId);

      return {
        text: text?.answerCount,
        select: select?.answerCount,
        options: select?.optionAnswerCounts,
      };
    });
  };

  await expect(answerWith({ [textId]: "Vegan", [selectId]: shirt("s") })).resolves.toEqual({
    text: 1,
    select: 1,
    options: { s: 1 },
  });
  await expect(answerWith({ [textId]: "Vegan", [selectId]: shirt("m") })).resolves.toEqual({
    text: 1,
    select: 1,
    options: { m: 1 },
  });
  await expect(answerWith({ [textId]: "", [selectId]: null })).resolves.toEqual({
    text: 0,
    select: 0,
    options: {},
  });
});

test("an edit keeps what another organiser saved to the other answers, and saves a cleared answer as cleared", async () => {
  const { t, registration, asAdmin, textId, checkboxId } = await setUpEventWithFields();
  const registrationId = registration._id;

  const answers = async () => {
    const saved = await t.run((ctx) => ctx.db.get("registrations", registrationId));

    return {
      name: saved?.attendeeName,
      dietary: saved?.fieldValues[textId]?.value,
      photos: saved?.fieldValues[checkboxId]?.value,
    };
  };

  await asAdmin.mutation(api.registrations.update, {
    registrationId,
    answers: { [textId]: "Allergic to nuts", [checkboxId]: true },
  });
  await asAdmin.mutation(api.registrations.update, { registrationId, attendeeName: "Ana Tui" });
  await expect(answers()).resolves.toEqual({
    name: "Ana Tui",
    dietary: "Allergic to nuts",
    photos: true,
  });

  await asAdmin.mutation(api.registrations.update, {
    registrationId,
    answers: { [textId]: "" },
    replacing: { answers: { [textId]: "Allergic to nuts" } },
  });
  await expect(answers()).resolves.toEqual({ name: "Ana Tui", dietary: null, photos: true });
});

test("an edit that replaces something changed since it was shown saves nothing and returns the stored values", async () => {
  const { t, registration, asAdmin, textId, selectId } = await setUpEventWithFields();
  const registrationId = registration._id;
  const read = () => t.run((ctx) => ctx.db.get("registrations", registrationId));

  await asAdmin.mutation(api.registrations.update, {
    registrationId,
    attendeeName: "Ana Tui",
    answers: { [textId]: "Allergic to nuts", [selectId]: shirt("m") },
  });

  const stored = await read();

  const edit = {
    registrationId,
    attendeeName: "Anna",
    attendeeEmail: "anna@example.com",
    answers: { [textId]: "Vegan", [selectId]: shirt("m") },
  };

  await expect(
    asAdmin.mutation(api.registrations.update, {
      ...edit,
      replacing: {
        attendeeName: registration.attendeeName,
        attendeeEmail: registration.attendeeEmail,
        answers: { [textId]: null, [selectId]: null },
      },
    }),
  ).resolves.toEqual({
    kind: "changedMeanwhile",
    stored: { attendeeName: "Ana Tui", answers: { [textId]: "Allergic to nuts" } },
  });
  await expect(read()).resolves.toEqual(stored);

  await expect(
    asAdmin.mutation(api.registrations.update, {
      ...edit,
      answers: { [textId]: "Vegan", [selectId]: shirt("l") },
      replacing: {
        attendeeName: "Ana Tui",
        answers: {
          [textId]: "Allergic to nuts",
          [selectId]: { optionId: "m", label: "M before it was renamed" },
        },
      },
    }),
  ).resolves.toEqual({ kind: "saved" });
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
    asAdmin.mutation(api.registrations.update, {
      ...base,
      answers: { [selectId]: { optionId: "xl", label: "XL" } },
    }),
  ).rejects.toThrow("is not one of the Shirt options");

  await asAdmin.mutation(api.registrations.update, {
    ...base,
    answers: { [checkboxId]: true, [textId]: "None", [selectId]: shirt("m") },
  });
});

test("select options can change once a Registration has answered the field", async () => {
  const { t, event, asAdmin } = await setUpEventWithFields();

  const fieldId = await asAdmin.mutation(api.participantFields.create, {
    eventId: event._id,
    label: "Size",
    type: "select",
    required: true,
    options: SHIRT_OPTIONS.slice(0, 2),
  });

  await registerVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Ana Ngata",
    attendeeEmail: "ana@example.com",
    answers: { [fieldId]: shirt("s") },
  });

  const renamed = [
    { id: "s", label: "Small" },
    { id: "m", label: "Medium" },
  ];

  await asAdmin.mutation(api.participantFields.update, {
    fieldId,
    options: renamed,
    optionsRevision: 0,
  });
  await t.finishAllScheduledFunctions(() => {});

  const reg = await t.run(async (ctx) => {
    const rows = await ctx.db
      .query("registrations")
      .withIndex("by_event_and_email", (q) =>
        q.eq("eventId", event._id).eq("attendeeEmail", "ana@example.com"),
      )
      .take(1);

    return itemAt(rows, 0);
  });

  expect(reg.fieldValues[fieldId]?.value).toEqual({ optionId: "s", label: "Small" });

  const grown = [...renamed, { id: "l", label: "Large" }];

  await asAdmin.mutation(api.participantFields.update, {
    fieldId,
    options: grown,
    optionsRevision: 1,
  });

  await asAdmin.mutation(api.participantFields.update, {
    fieldId,
    options: renamed.slice(1),
    optionsRevision: 2,
  });

  const fields = await asAdmin.query(api.participantFields.listForEvent, { eventId: event._id });

  const savedOptions = fields.find((field) => field._id === fieldId)?.options ?? [];

  expect(savedOptions.filter((option) => option.removedAt === undefined)).toEqual(renamed.slice(1));
  expect(savedOptions.find((option) => option.id === "s")?.removedAt).toBeTruthy();

  const afterRemoval = await t.run(async (ctx) => {
    const rows = await ctx.db
      .query("registrations")
      .withIndex("by_event_and_email", (q) =>
        q.eq("eventId", event._id).eq("attendeeEmail", "ana@example.com"),
      )
      .take(1);

    return itemAt(rows, 0);
  });

  expect(afterRemoval.fieldValues[fieldId]?.value).toEqual({ optionId: "s", label: "Small" });
});

test("option usage counts answers per option and survives removing one", async () => {
  const { t, event, asAdmin } = await setUpEventWithFields();

  const fieldId = await asAdmin.mutation(api.participantFields.create, {
    eventId: event._id,
    label: "Size",
    type: "select",
    required: false,
    options: SHIRT_OPTIONS,
  });

  await registerVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Ana Ngata",
    attendeeEmail: "ana@example.com",
    answers: { [fieldId]: shirt("s") },
  });

  await registerVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Bo Chen",
    attendeeEmail: "bo@example.com",
    answers: { [fieldId]: shirt("m") },
  });

  const beforeRemoval = await asAdmin.query(api.participantFields.listForEvent, {
    eventId: event._id,
  });

  expect(beforeRemoval.find((field) => field._id === fieldId)?.optionAnswerCounts).toEqual({
    s: 1,
    m: 1,
  });

  await asAdmin.mutation(api.participantFields.update, {
    fieldId,
    options: SHIRT_OPTIONS.slice(1),
    optionsRevision: 0,
  });

  const afterRemoval = await asAdmin.query(api.participantFields.listForEvent, {
    eventId: event._id,
  });

  expect(afterRemoval.find((field) => field._id === fieldId)?.optionAnswerCounts).toEqual({
    s: 1,
    m: 1,
  });
});

test("a blank select cell imports, and re-importing a removed option's label keeps its answer", async () => {
  const { t, event, asAdmin } = await setUpEventWithFields();

  const fieldId = await asAdmin.mutation(api.participantFields.create, {
    eventId: event._id,
    label: "Size",
    type: "select",
    required: false,
    options: SHIRT_OPTIONS.slice(0, 2),
  });

  const registration = await registerVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Ana Ngata",
    attendeeEmail: "ana@example.com",
    answers: { [fieldId]: shirt("s") },
  });

  const blank = await asAdmin.mutation(api.registrations.importByRegistrationId, {
    eventId: event._id,
    rows: [{ rowNumber: 2, registrationId: registration.registrationId, answers: {} }],
  });

  expect(blank.imported).toBe(1);

  await asAdmin.mutation(api.participantFields.update, {
    fieldId,
    options: [{ id: "m", label: "M" }],
    optionsRevision: 0,
  });

  const roundTrip = await asAdmin.mutation(api.registrations.importByRegistrationId, {
    eventId: event._id,
    rows: [
      {
        rowNumber: 2,
        registrationId: registration.registrationId,
        answers: { [fieldId]: { unmatchedLabel: "S" } },
      },
    ],
  });

  expect(roundTrip.failed).toEqual([]);

  const stored = await t.run(async (ctx) => {
    const doc = await ctx.db.get("registrations", registration.registrationId);

    return doc?.fieldValues[fieldId]?.value;
  });

  expect(stored).toEqual({ optionId: "s", label: "S" });
});

test("a blank select cell imports a new registration", async () => {
  const { event, asAdmin } = await setUpEventWithFields();

  const fieldId = await asAdmin.mutation(api.participantFields.create, {
    eventId: event._id,
    label: "Size",
    type: "select",
    required: false,
    options: SHIRT_OPTIONS,
  });

  const imported = await asAdmin.mutation(api.registrations.importBatch, {
    eventId: event._id,
    rows: [
      {
        rowNumber: 2,
        attendeeName: "Bo Chen",
        attendeeEmail: "bo@example.com",
        answers: { [fieldId]: null },
      },
    ],
    sendConfirmationEmails: false,
  });

  expect(imported.imported).toBe(1);
});

test("a rename reaches an answer held by a paid checkout when it completes", async () => {
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_fixture");
  const { t, event, asAdmin, selectId } = await setUpEventWithFields({ ticketPriceCents: 2_500 });

  const prepared = await prepareVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Ana Ngata",
    attendeeEmail: "ana@example.com",
    answers: { [selectId]: shirt("s") },
    submissionKey: nextSubmissionKey(),
  });

  if (prepared.kind !== "paid") throw new Error("Expected a paid checkout");

  await asAdmin.mutation(api.participantFields.update, {
    fieldId: selectId,
    options: [
      { id: "s", label: "Small" },
      { id: "m", label: "M" },
    ],
    optionsRevision: 0,
  });

  await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId: prepared.checkoutId,
    stripeSessionId: "cs_select_rename",
  });

  await t.mutation(internal.checkouts.lifecycle.complete, {
    stripeSessionId: "cs_select_rename",
  });

  const registration = await t.run(async (ctx) => {
    const rows = await ctx.db
      .query("registrations")
      .withIndex("by_event_and_email", (q) =>
        q.eq("eventId", event._id).eq("attendeeEmail", "ana@example.com"),
      )
      .take(1);

    return itemAt(rows, 0);
  });

  expect(registration.fieldValues[selectId]?.value).toEqual({ optionId: "s", label: "Small" });
  expect(registration.searchText).toContain("Small");
  vi.unstubAllEnvs();
});

test("a removed option keeps the label it was renamed to before the sweep ran", async () => {
  const { t, event, asAdmin } = await setUpEventWithFields();

  const fieldId = await asAdmin.mutation(api.participantFields.create, {
    eventId: event._id,
    label: "Size",
    type: "select",
    required: false,
    options: SHIRT_OPTIONS.slice(0, 2),
  });

  await registerVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Ana Ngata",
    attendeeEmail: "ana@example.com",
    answers: { [fieldId]: shirt("s") },
  });

  await asAdmin.mutation(api.participantFields.update, {
    fieldId,
    options: [
      { id: "s", label: "Small" },
      { id: "m", label: "M" },
    ],
    optionsRevision: 0,
  });

  await asAdmin.mutation(api.participantFields.update, {
    fieldId,
    options: [{ id: "m", label: "M" }],
    optionsRevision: 1,
  });

  await t.finishAllScheduledFunctions(() => {});

  const reg = await t.run(async (ctx) => {
    const rows = await ctx.db
      .query("registrations")
      .withIndex("by_event_and_email", (q) =>
        q.eq("eventId", event._id).eq("attendeeEmail", "ana@example.com"),
      )
      .take(1);

    return itemAt(rows, 0);
  });

  expect(reg.fieldValues[fieldId]?.value).toEqual({ optionId: "s", label: "Small" });
});

test("a removed option cannot answer a new registration", async () => {
  const { t, event, asAdmin } = await setUpEventWithFields();

  const fieldId = await asAdmin.mutation(api.participantFields.create, {
    eventId: event._id,
    label: "Size",
    type: "select",
    required: false,
    options: SHIRT_OPTIONS.slice(0, 2),
  });

  await registerVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Ana Ngata",
    attendeeEmail: "ana@example.com",
    answers: { [fieldId]: shirt("s") },
  });

  await asAdmin.mutation(api.participantFields.update, {
    fieldId,
    options: [{ id: "m", label: "M" }],
    optionsRevision: 0,
  });

  await expect(
    registerVerified(t, {
      eventSlug: event.slug,
      attendeeName: "Bo Chen",
      attendeeEmail: "bo@example.com",
      answers: { [fieldId]: shirt("s") },
    }),
  ).rejects.toThrow("is not one of the Size options");
});

test("the public Event and its preview return only what the registration form needs from each Participant Field", async () => {
  const { t, event, asAdmin, checkboxId, textId, selectId } = await setUpEventWithFields();

  await registerVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Ana Ngata",
    attendeeEmail: "ana@example.com",
    answers: { [selectId]: shirt("s") },
  });

  await asAdmin.mutation(api.participantFields.update, {
    fieldId: selectId,
    options: SHIRT_OPTIONS.slice(1),
    optionsRevision: 0,
  });

  const stored = await t.run(async (ctx) => await ctx.db.get("participantFields", selectId));

  expect(stored).toMatchObject({
    answerCount: 1,
    optionAnswerCounts: { s: 1 },
    options: expect.arrayContaining([{ id: "s", label: "S", removedAt: expect.any(Number) }]),
  });

  const formFields = [
    { _id: checkboxId, label: "Photos", type: "checkbox", required: false, options: [] },
    { _id: textId, label: "Dietary", type: "text", required: false, options: [] },
    {
      _id: selectId,
      label: "Shirt",
      type: "select",
      required: false,
      options: [
        { id: "m", label: "M" },
        { id: "l", label: "L" },
      ],
    },
  ];

  const publicEvent = await t.query(api.events.queries.getPublic, { eventSlug: event.slug });

  expect(publicEvent?.fields).toEqual(formFields);

  await t.run(async (ctx) => {
    await ctx.db.patch("events", event._id, { status: "draft", previewToken: "preview-token" });
  });

  const preview = await t.query(api.events.queries.getPreview, {
    eventSlug: event.slug,
    token: "preview-token",
  });

  expect(preview?.fields).toEqual(formFields);
});

test("re-adding a removed label keeps the answers on the option", async () => {
  const { t, event, asAdmin } = await setUpEventWithFields();

  const fieldId = await asAdmin.mutation(api.participantFields.create, {
    eventId: event._id,
    label: "Size",
    type: "select",
    required: false,
    options: SHIRT_OPTIONS.slice(0, 2),
  });

  await registerVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Ana Ngata",
    attendeeEmail: "ana@example.com",
    answers: { [fieldId]: shirt("s") },
  });

  await asAdmin.mutation(api.participantFields.update, {
    fieldId,
    options: [{ id: "m", label: "M" }],
    optionsRevision: 0,
  });

  await asAdmin.mutation(api.participantFields.update, {
    fieldId,
    options: [
      { id: "m", label: "M" },
      { id: "fresh", label: "S" },
    ],
    optionsRevision: 1,
  });

  const fields = await asAdmin.query(api.participantFields.listForEvent, { eventId: event._id });

  expect(fields.find((field) => field._id === fieldId)?.options).toEqual([
    { id: "m", label: "M" },
    { id: "s", label: "S" },
  ]);

  expect(fields.find((field) => field._id === fieldId)?.optionAnswerCounts).toEqual({ s: 1 });
});

function smuggledOption(id: string, label: string, removedAt: number) {
  return { id, label, removedAt };
}

test("renaming an answered option onto a removed label keeps the rename", async () => {
  const { t, event, asAdmin } = await setUpEventWithFields();

  const fieldId = await asAdmin.mutation(api.participantFields.create, {
    eventId: event._id,
    label: "Size",
    type: "select",
    required: false,
    options: SHIRT_OPTIONS.slice(0, 2),
  });

  await registerVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Ana Ngata",
    attendeeEmail: "ana@example.com",
    answers: { [fieldId]: shirt("s") },
  });

  await registerVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Bo Chen",
    attendeeEmail: "bo@example.com",
    answers: { [fieldId]: shirt("m") },
  });

  await asAdmin.mutation(api.participantFields.update, {
    fieldId,
    options: [{ id: "s", label: "S" }],
    optionsRevision: 0,
  });

  await asAdmin.mutation(api.participantFields.update, {
    fieldId,
    options: [{ id: "s", label: "M" }],
    optionsRevision: 1,
  });

  await t.finishAllScheduledFunctions(() => {});

  const fields = await asAdmin.query(api.participantFields.listForEvent, { eventId: event._id });
  const options = fields.find((field) => field._id === fieldId)?.options ?? [];

  expect(options.filter((option) => option.removedAt === undefined)).toEqual([
    { id: "s", label: "M" },
  ]);

  const registration = await t.run(async (ctx) => {
    const rows = await ctx.db
      .query("registrations")
      .withIndex("by_event_and_email", (q) =>
        q.eq("eventId", event._id).eq("attendeeEmail", "ana@example.com"),
      )
      .take(1);

    return itemAt(rows, 0);
  });

  expect(registration.fieldValues[fieldId]?.value).toEqual({ optionId: "s", label: "M" });
});

test("a removedAt sent by a client is refused outright", async () => {
  const { event, asAdmin } = await setUpEventWithFields();

  await expect(
    asAdmin.mutation(api.participantFields.create, {
      eventId: event._id,
      label: "Size",
      type: "select",
      required: false,
      options: [
        smuggledOption("s", "Small", Date.now()),
        smuggledOption("s2", "Small", Date.now()),
      ],
    }),
  ).rejects.toThrow("removedAt");
});

test("a paid checkout retry still passes after its option is removed", async () => {
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_fixture");
  const { t, event, asAdmin, selectId } = await setUpEventWithFields({ ticketPriceCents: 2_500 });
  const submissionKey = nextSubmissionKey();

  const prepared = await prepareVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Ana Ngata",
    attendeeEmail: "ana@example.com",
    answers: { [selectId]: shirt("s") },
    submissionKey,
  });

  expect(prepared.kind).toBe("paid");

  await asAdmin.mutation(api.participantFields.update, {
    fieldId: selectId,
    options: [{ id: "m", label: "M" }],
    optionsRevision: 0,
  });

  const retried = await prepareVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Ana Ngata",
    attendeeEmail: "ana@example.com",
    answers: { [selectId]: shirt("s") },
    submissionKey,
  });

  expect(retried.kind).toBe("paid");
  vi.unstubAllEnvs();
});

test("a missing or stale options revision is refused with the current revision", async () => {
  const { event, asAdmin } = await setUpEventWithFields();

  const fieldId = await asAdmin.mutation(api.participantFields.create, {
    eventId: event._id,
    label: "Size",
    type: "select",
    required: false,
    options: SHIRT_OPTIONS.slice(0, 2),
  });

  await asAdmin.mutation(api.participantFields.update, {
    fieldId,
    options: SHIRT_OPTIONS,
    optionsRevision: 0,
  });

  await expect(
    asAdmin.mutation(api.participantFields.update, {
      fieldId,
      options: [{ id: "s", label: "Small" }],
      optionsRevision: 0,
    }),
  ).rejects.toThrow(
    "The options changed since the field was loaded: optionsRevision 0 is stale; current is 1",
  );

  await expect(
    asAdmin.mutation(api.participantFields.update, {
      fieldId,
      options: [{ id: "s", label: "Small" }],
    }),
  ).rejects.toThrow("optionsRevision is required when options is provided; current is 1");

  const field = await asAdmin.query(api.participantFields.listForEvent, { eventId: event._id });

  expect(field.find((candidate) => candidate._id === fieldId)?.options).toEqual(SHIRT_OPTIONS);
});

test("option labels must be different", async () => {
  const { event, asAdmin } = await setUpEventWithFields();

  await expect(
    asAdmin.mutation(api.participantFields.create, {
      eventId: event._id,
      label: "Size",
      type: "select",
      required: false,
      options: [{ id: "$bad", label: "Small" }],
    }),
  ).rejects.toThrow("option ids must start with a letter or digit");

  await expect(
    asAdmin.mutation(api.participantFields.create, {
      eventId: event._id,
      label: "Size",
      type: "select",
      required: false,
      options: [{ id: "_bad", label: "Small" }],
    }),
  ).rejects.toThrow("option ids must start with a letter or digit");

  await expect(
    asAdmin.mutation(api.participantFields.create, {
      eventId: event._id,
      label: "Size",
      type: "select",
      required: false,
      options: [
        { id: "s", label: "Extra Small" },
        { id: "s2", label: " extra   small " },
      ],
    }),
  ).rejects.toThrow("Participant field options must have different labels");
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
    prepareVerified(t, {
      eventSlug: event.slug,
      attendeeName: "Ana Ngata",
      attendeeEmail: "ana@example.com",
      answers: { [checkboxId]: "yes" },
      submissionKey: nextSubmissionKey(),
    }),
  ).rejects.toThrow("Photos must be a yes/no value");
  vi.unstubAllEnvs();
});

test("select options can change while a paid checkout holds an answer", async () => {
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_fixture");
  const { t, event, asAdmin, selectId } = await setUpEventWithFields({ ticketPriceCents: 2_500 });

  const prepared = await prepareVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Ana Ngata",
    attendeeEmail: "ana@example.com",
    answers: { [selectId]: shirt("s") },
    submissionKey: nextSubmissionKey(),
  });

  expect(prepared.kind).toBe("paid");

  const fields = await asAdmin.query(api.participantFields.listForEvent, { eventId: event._id });
  expect(fields.find((field) => field._id === selectId)?.hasAnswers).toBe(true);

  await asAdmin.mutation(api.participantFields.update, {
    fieldId: selectId,
    options: [
      { id: "m", label: "M" },
      { id: "l", label: "L" },
    ],
    optionsRevision: 0,
  });
  vi.unstubAllEnvs();
});

test("admin-only fields are rejected publicly and hidden from event and ticket payloads", async () => {
  const { t, event, asAdmin, registration, textId } = await setUpEventWithFields();
  await asAdmin.mutation(api.participantFields.update, {
    fieldId: textId,
    filledBy: "admin",
    required: true,
  });

  const args = {
    eventSlug: event.slug,
    attendeeName: "Ana Ngata",
    attendeeEmail: "ana@example.com",
  };

  await expect(registerVerified(t, { ...args, answers: { [textId]: "Secret" } })).rejects.toThrow(
    "Only an admin",
  );
  const result = await registerVerified(t, { ...args, answers: {} });

  const updated = await asAdmin.mutation(api.registrations.importByRegistrationId, {
    eventId: event._id,
    rows: [
      { rowNumber: 2, registrationId: result.registrationId, answers: { [textId]: "Secret" } },
    ],
  });

  expect(updated.imported).toBe(1);
  const ticket = await t.query(api.tickets.getByAccessToken, { accessToken: result.accessToken });
  expect(ticket?.registration).toEqual({
    attendeeName: args.attendeeName,
    attendeeEmail: args.attendeeEmail,
  });
  expect(
    (await t.run(async (ctx) => await ctx.db.get("registrations", result.registrationId)))
      ?.fieldValues[textId]?.value,
  ).toBe("Secret");
  expect(registration._id).not.toBe(result.registrationId);
});

test("ID imports distinguish shared emails and reject the entire file on unresolved rows or invalid values", async () => {
  const { t, event, asAdmin, registration, textId, selectId } = await setUpEventWithFields();

  const second = await t.run(async (ctx) => {
    const { registration: reg } = await insertRegistration(ctx, { event });
    await ctx.db.patch("registrations", reg._id, { attendeeEmail: registration.attendeeEmail });

    return reg;
  });

  const rows = [registration, second].map((reg, i) => ({
    rowNumber: i + 2,
    registrationId: reg._id,
    answers: { [textId]: `Table ${i + 1}` },
  }));

  const unresolved = await asAdmin.mutation(api.registrations.importByRegistrationId, {
    eventId: event._id,
    rows: [...rows, { rowNumber: 4, registrationId: "", answers: {} }],
  });

  expect(unresolved.imported).toBe(0);
  expect(itemAt(unresolved.failed, 0).reason).toBe("Missing registration ID");
  expect(
    (await t.run(async (ctx) => await ctx.db.get("registrations", registration._id)))?.fieldValues[
      textId
    ],
  ).toBeUndefined();

  const invalid = await asAdmin.mutation(api.registrations.importByRegistrationId, {
    eventId: event._id,
    rows: [...rows, { rowNumber: 4, registrationId: "unknown", answers: {} }],
  });

  expect(invalid.imported).toBe(0);

  const badOption = await asAdmin.mutation(api.registrations.importByRegistrationId, {
    eventId: event._id,
    rows: [{ ...itemAt(rows, 0), answers: { [selectId]: { optionId: "xl", label: "XL" } } }],
  });

  expect(badOption.imported).toBe(0);
  expect(
    (await asAdmin.mutation(api.registrations.importByRegistrationId, { eventId: event._id, rows }))
      .imported,
  ).toBe(2);

  for (const [i, reg] of [registration, second].entries()) {
    expect(
      (await t.run(async (ctx) => await ctx.db.get("registrations", reg._id)))?.fieldValues[textId]
        ?.value,
    ).toBe(`Table ${i + 1}`);
  }
});

test("email imports update existing registrations and count every new answer", async () => {
  const { t, event, asAdmin, registration, textId } = await setUpEventWithFields();

  const second = await t.run(
    async (ctx) =>
      (await insertRegistration(ctx, { event, email: "second@example.com" })).registration,
  );

  const result = await asAdmin.mutation(api.registrations.importBatch, {
    eventId: event._id,
    sendConfirmationEmails: false,
    rows: [registration, second].map((reg, i) => ({
      rowNumber: i + 2,
      attendeeName: reg.attendeeName,
      attendeeEmail: reg.attendeeEmail,
      answers: { [textId]: "Filled" },
    })),
  });

  expect(result.imported).toBe(2);
  expect(
    (await t.run(async (ctx) => await ctx.db.get("participantFields", textId)))?.answerCount,
  ).toBe(2);
  expect(
    (await t.run(async (ctx) => await ctx.db.get("registrations", registration._id)))?.fieldValues[
      textId
    ]?.value,
  ).toBe("Filled");
});

test("anonymous registration, waitlist and checkout refuse over-long names and answers", async () => {
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_fixture");
  const { t, event, textId } = await setUpEventWithFields();
  const paid = await setUpEventWithFields({ ticketPriceCents: 2500 });

  const waitlistEvent = await t.run(
    async (ctx) => await insertEvent(ctx, { orgId: event.orgId, status: "waitlist" }),
  );

  const longestName = "N".repeat(PERSON_NAME_MAX_CHARS);
  const longestAnswer = "A".repeat(PARTICIPANT_ANSWER_MAX_CHARS);
  const nameTooLong = `Name must be ${PERSON_NAME_MAX_CHARS} characters or fewer`;
  const answerTooLong = `Dietary must be ${PARTICIPANT_ANSWER_MAX_CHARS} characters or fewer`;

  const registration = (attendeeName: string, answer: string, email: string) => ({
    eventSlug: event.slug,
    attendeeName,
    attendeeEmail: email,
    answers: { [textId]: answer },
  });

  await expect(
    registerVerified(t, registration(`${longestName}N`, "None", "long-name@example.com")),
  ).rejects.toThrow(nameTooLong);

  await expect(
    registerVerified(t, registration("Ana", `${longestAnswer}A`, "long-answer@example.com")),
  ).rejects.toThrow(answerTooLong);

  await expect(
    joinWaitlistVerified(t, {
      eventSlug: waitlistEvent.slug,
      name: `${longestName}N`,
      email: "long-waitlist@example.com",
    }),
  ).rejects.toThrow(nameTooLong);

  const checkout = (attendeeName: string, answer: string, email: string) => ({
    eventSlug: paid.event.slug,
    attendeeName,
    attendeeEmail: email,
    answers: { [paid.textId]: answer },
    submissionKey: nextSubmissionKey(),
  });

  await expect(
    prepareVerified(paid.t, checkout(`${longestName}N`, "None", "long-name@example.com")),
  ).rejects.toThrow(nameTooLong);

  await expect(
    prepareVerified(paid.t, checkout("Ana", `${longestAnswer}A`, "long-answer@example.com")),
  ).rejects.toThrow(answerTooLong);

  await registerVerified(t, registration(longestName, longestAnswer, "at-limit@example.com"));
  await joinWaitlistVerified(t, {
    eventSlug: waitlistEvent.slug,
    name: longestName,
    email: "at-limit@example.com",
  });
  await prepareVerified(paid.t, checkout(longestName, longestAnswer, "at-limit@example.com"));

  const stored = await t.run(async (ctx) => ({
    registrations: await ctx.db
      .query("registrations")
      .withIndex("by_event_and_email", (q) =>
        q.eq("eventId", event._id).eq("attendeeEmail", "at-limit@example.com"),
      )
      .take(2),
    waitlist: await ctx.db
      .query("waitlistEntries")
      .withIndex("by_event", (q) => q.eq("eventId", waitlistEvent._id))
      .take(2),
  }));

  const checkouts = await paid.t.run(
    async (ctx) =>
      await ctx.db
        .query("checkoutSessions")
        .withIndex("by_event_and_email", (q) => q.eq("eventId", paid.event._id))
        .take(2),
  );

  expect(
    stored.registrations.map((row) => [row.attendeeName, row.fieldValues[textId]?.value]),
  ).toEqual([[longestName, longestAnswer]]);
  expect(stored.waitlist.map((row) => row.name)).toEqual([longestName]);
  expect(checkouts.map((row) => [row.attendeeName, row.fieldValues[paid.textId]?.value])).toEqual([
    [longestName, longestAnswer],
  ]);
});

async function addTextareaFields(t: TestConvexApp, eventId: Id<"events">, labels: string[]) {
  return await t.run(
    async (ctx) =>
      await Promise.all(
        labels.map(
          async (label) =>
            await ctx.db.insert("participantFields", {
              eventId,
              key: label,
              label,
              type: "textarea",
              required: false,
              order: 1,
              answerCount: 0,
              optionAnswerCounts: {},
              optionsRevision: 0,
              updatedAt: Date.now(),
            }),
        ),
      ),
  );
}

function answersNear(fieldIds: Id<"participantFields">[], lastAnswerLength: number) {
  return {
    [itemAt(fieldIds, 0)]: "A".repeat(PARTICIPANT_ANSWER_MAX_CHARS),
    [itemAt(fieldIds, 1)]: "B".repeat(PARTICIPANT_ANSWER_MAX_CHARS),
    [itemAt(fieldIds, 2)]: "C".repeat(lastAnswerLength),
  };
}

const LAST_AT_BUDGET = PARTICIPANT_ANSWERS_TOTAL_MAX_CHARS - 2 * PARTICIPANT_ANSWER_MAX_CHARS;

test("anonymous registration refuses answers whose combined length exceeds the total budget", async () => {
  const { t, event, textId } = await setUpEventWithFields();
  const fieldIds = [textId, ...(await addTextareaFields(t, event._id, ["Notes", "Access"]))];

  const register = (email: string, lastAnswerLength: number) =>
    registerVerified(t, {
      eventSlug: event.slug,
      attendeeName: "Ana Ngata",
      attendeeEmail: email,
      answers: answersNear(fieldIds, lastAnswerLength),
    });

  await expect(register("over@example.com", LAST_AT_BUDGET + 1)).rejects.toThrow(
    PARTICIPANT_ANSWERS_TOTAL_MESSAGE,
  );
  await expect(register("at-budget@example.com", LAST_AT_BUDGET)).resolves.toMatchObject({
    kind: "registered",
  });
});

test("an Admin edit cannot push a Registration's answers past the total budget", async () => {
  const { t, event, registration, asAdmin, textId } = await setUpEventWithFields();
  const fieldIds = [textId, ...(await addTextareaFields(t, event._id, ["Notes", "Access"]))];

  const update = (lastAnswerLength: number) =>
    asAdmin.mutation(api.registrations.update, {
      registrationId: registration._id,
      attendeeName: registration.attendeeName,
      attendeeEmail: registration.attendeeEmail,
      checkedIn: false,
      answers: answersNear(fieldIds, lastAnswerLength),
    });

  await expect(update(LAST_AT_BUDGET + 1)).rejects.toThrow(PARTICIPANT_ANSWERS_TOTAL_MESSAGE);
  await update(LAST_AT_BUDGET);
});

test("the form shows the total-budget error on the last answered field", async () => {
  const { t, event } = await setUpEventWithFields();
  const ids = await addTextareaFields(t, event._id, ["First", "Second", "Third", "Empty"]);

  const fields = await t.run(async (ctx) =>
    (await Promise.all(ids.map(async (id) => await ctx.db.get("participantFields", id)))).filter(
      (field) => field !== null,
    ),
  );

  const answersSchema = z
    .object({ answers: participantAnswersSchema })
    .superRefine((value, ctx) => {
      validateParticipantAnswers(value.answers, fields, ctx);
    });

  const result = answersSchema.safeParse({
    answers: {
      [itemAt(ids, 0)]: "A".repeat(PARTICIPANT_ANSWER_MAX_CHARS),
      [itemAt(ids, 1)]: "B".repeat(PARTICIPANT_ANSWER_MAX_CHARS),
      [itemAt(ids, 2)]: "C".repeat(LAST_AT_BUDGET + 1),
      [itemAt(ids, 3)]: "",
    },
  });

  expect(result.error?.issues.map((issue) => [issue.path, issue.message])).toEqual([
    [["answers", ids[2]], PARTICIPANT_ANSWERS_TOTAL_MESSAGE],
  ]);
});

test("a CSV merge cannot push a Registration's kept answers past the total budget", async () => {
  const { t, event, registration, asAdmin, textId } = await setUpEventWithFields();
  const fieldIds = [textId, ...(await addTextareaFields(t, event._id, ["Notes", "Access"]))];

  await asAdmin.mutation(api.registrations.update, {
    registrationId: registration._id,
    attendeeName: registration.attendeeName,
    attendeeEmail: registration.attendeeEmail,
    checkedIn: false,
    answers: answersNear(fieldIds, 0),
  });

  const merge = (lastAnswerLength: number) =>
    asAdmin.mutation(api.registrations.importByRegistrationId, {
      eventId: event._id,
      rows: [
        {
          rowNumber: 2,
          registrationId: registration._id,
          answers: { [itemAt(fieldIds, 2)]: "C".repeat(lastAnswerLength) },
        },
      ],
    });

  await expect(merge(LAST_AT_BUDGET + 1)).resolves.toEqual({
    imported: 0,
    failed: [{ rowNumber: 2, email: "", reason: PARTICIPANT_ANSWERS_TOTAL_MESSAGE }],
  });
  await expect(merge(LAST_AT_BUDGET)).resolves.toMatchObject({ imported: 1, failed: [] });
});

test("a blank answer is stored as no answer, so it never counts toward the total", async () => {
  const { t, event, textId } = await setUpEventWithFields();

  await registerVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Ana Ngata",
    attendeeEmail: "blank@example.com",
    answers: { [textId]: " ".repeat(PARTICIPANT_ANSWER_MAX_CHARS) },
  });

  const stored = await t.run(
    async (ctx) =>
      await ctx.db
        .query("registrations")
        .withIndex("by_event_and_email", (q) =>
          q.eq("eventId", event._id).eq("attendeeEmail", "blank@example.com"),
        )
        .unique(),
  );

  expect(stored?.fieldValues[textId]?.value).toBeNull();
});

test("a phone answer stores E.164 with the chosen country and rejects numbers that are not valid there", async () => {
  const { t, event, asAdmin } = await setUpEventWithFields();

  const phoneId = await asAdmin.mutation(api.participantFields.create, {
    eventId: event._id,
    label: "Mobile",
    type: "phone",
    required: true,
  });

  const base = {
    eventSlug: event.slug,
    attendeeName: "Ana Ngata",
    attendeeEmail: "ana@example.com",
  };

  const local = await registerVerified(t, { ...base, answers: { [phoneId]: "021 123 4567" } });

  await expect(
    registerVerified(t, { ...base, answers: { [phoneId]: { country: "NZ", text: "021 123 45" } } }),
  ).rejects.toThrow("Mobile must be a valid New Zealand phone number");

  const international = await registerVerified(t, {
    ...base,
    attendeeEmail: "bea@example.com",
    answers: { [phoneId]: "+61 412 345 678" },
  });

  const storedLocal = await t.run(
    async (ctx) => await ctx.db.get("registrations", local.registrationId),
  );

  expect(storedLocal?.fieldValues[phoneId]?.value).toEqual({ country: "NZ", e164: "+64211234567" });
  expect(storedLocal?.searchText).toContain("021 123 4567");

  const storedInternational = await t.run(
    async (ctx) => await ctx.db.get("registrations", international.registrationId),
  );

  expect(storedInternational?.fieldValues[phoneId]?.value).toEqual({
    country: "AU",
    e164: "+61412345678",
  });

  const found = await asAdmin.query(api.registrations.searchForEvent, {
    eventId: event._id,
    term: "021 123 4567",
  });

  expect(found.map((registration) => registration._id)).toContain(local.registrationId);

  const nationalDigits = await asAdmin.query(api.registrations.searchForEvent, {
    eventId: event._id,
    term: "0211234567",
  });

  expect(nationalDigits.map((registration) => registration._id)).toContain(local.registrationId);
});

test("a phone answer imported from a CSV is parsed in the importing country and bad rows are reported", async () => {
  const { t, event, asAdmin } = await setUpEventWithFields();

  const phoneId = await asAdmin.mutation(api.participantFields.create, {
    eventId: event._id,
    label: "Mobile",
    type: "phone",
    required: false,
  });

  const result = await asAdmin.mutation(api.registrations.importBatch, {
    eventId: event._id,
    sendConfirmationEmails: false,
    rows: [
      {
        rowNumber: 2,
        attendeeName: "Ana Ngata",
        attendeeEmail: "ana@example.com",
        answers: { [phoneId]: { country: "NZ", text: "021 123 4567" } },
      },
      {
        rowNumber: 3,
        attendeeName: "Bea Ngata",
        attendeeEmail: "bea@example.com",
        answers: { [phoneId]: { country: "NZ", text: "12" } },
      },
    ],
  });

  expect(result.imported).toBe(1);
  expect(result.failed).toEqual([
    { rowNumber: 3, email: "bea@example.com", reason: "Mobile is too short for New Zealand" },
  ]);

  const stored = await t.run(
    async (ctx) =>
      await ctx.db
        .query("registrations")
        .withIndex("by_event_and_email", (q) =>
          q.eq("eventId", event._id).eq("attendeeEmail", "ana@example.com"),
        )
        .unique(),
  );

  expect(stored?.fieldValues[phoneId]?.value).toEqual({ country: "NZ", e164: "+64211234567" });
});

test("a plain string answer resolves a select field's option by id then label", async () => {
  const { t, event, asAdmin } = await setUpEventWithFields();

  const selectId = await asAdmin.mutation(api.participantFields.create, {
    eventId: event._id,
    label: "Shirt size",
    type: "select",
    required: false,
    options: [
      { id: "s", label: "Small" },
      { id: "m", label: "Medium" },
      { id: "l", label: "Large" },
    ],
  });

  const result = await asAdmin.mutation(api.registrations.importBatch, {
    eventId: event._id,
    sendConfirmationEmails: false,
    rows: [
      {
        rowNumber: 2,
        attendeeName: "Ana Ngata",
        attendeeEmail: "by-id@example.com",
        answers: { [selectId]: "s" },
      },
      {
        rowNumber: 3,
        attendeeName: "Bea Ngata",
        attendeeEmail: "by-label@example.com",
        answers: { [selectId]: "Small" },
      },
      {
        rowNumber: 4,
        attendeeName: "Cora Ngata",
        attendeeEmail: "by-case-insensitive-label@example.com",
        answers: { [selectId]: "  small " },
      },
      {
        rowNumber: 5,
        attendeeName: "Dea Ngata",
        attendeeEmail: "by-object@example.com",
        answers: { [selectId]: { optionId: "s", label: "Small" } },
      },
      {
        rowNumber: 6,
        attendeeName: "Eli Ngata",
        attendeeEmail: "unknown-label@example.com",
        answers: { [selectId]: "Extra small" },
      },
    ],
  });

  expect(result.imported).toBe(4);
  expect(result.failed).toEqual([
    {
      rowNumber: 6,
      email: "unknown-label@example.com",
      reason: "Shirt size must be one of its options: Small, Medium, Large",
    },
  ]);

  const storedAnswer = async (email: string) => {
    const registration = await t.run(
      async (ctx) =>
        await ctx.db
          .query("registrations")
          .withIndex("by_event_and_email", (q) =>
            q.eq("eventId", event._id).eq("attendeeEmail", email),
          )
          .unique(),
    );

    return registration?.fieldValues[selectId]?.value;
  };

  expect(await storedAnswer("by-id@example.com")).toEqual({ optionId: "s", label: "Small" });
  expect(await storedAnswer("by-label@example.com")).toEqual({ optionId: "s", label: "Small" });
  expect(await storedAnswer("by-case-insensitive-label@example.com")).toEqual({
    optionId: "s",
    label: "Small",
  });
  expect(await storedAnswer("by-object@example.com")).toEqual({ optionId: "s", label: "Small" });
});

test("an import row missing two required answers names both in one reason", async () => {
  const { event, asAdmin } = await setUpEventWithFields();

  await asAdmin.mutation(api.participantFields.create, {
    eventId: event._id,
    label: "Shirt size",
    type: "select",
    required: true,
    options: [
      { id: "s", label: "Small" },
      { id: "m", label: "Medium" },
      { id: "l", label: "Large" },
    ],
  });

  const preferredNameId = await asAdmin.mutation(api.participantFields.create, {
    eventId: event._id,
    label: "Preferred name",
    type: "text",
    required: true,
  });

  const result = await asAdmin.mutation(api.registrations.importBatch, {
    eventId: event._id,
    sendConfirmationEmails: false,
    rows: [
      {
        rowNumber: 2,
        attendeeName: "Ana Ngata",
        attendeeEmail: "missing-both@example.com",
        answers: {},
      },
      {
        rowNumber: 3,
        attendeeName: "Bea Ngata",
        attendeeEmail: "missing-one@example.com",
        answers: { [preferredNameId]: "Bea" },
      },
    ],
  });

  expect(result.imported).toBe(0);
  expect(result.failed).toEqual([
    {
      rowNumber: 2,
      email: "missing-both@example.com",
      reason: "Shirt size is required; Preferred name is required",
    },
    {
      rowNumber: 3,
      email: "missing-one@example.com",
      reason: "Shirt size is required",
    },
  ]);
});

test("a row with unknown or archived field ids names each one and still reports its other answer errors", async () => {
  const { t, event, asAdmin, registration, selectId } = await setUpEventWithFields();

  const insertArchivedField = async (key: string, label: string) =>
    await t.run(
      async (ctx) =>
        await ctx.db.insert("participantFields", {
          eventId: event._id,
          key,
          label,
          type: "text",
          filledBy: "participant",
          required: false,
          order: 1,
          answerCount: 0,
          optionAnswerCounts: {},
          optionsRevision: 0,
          archivedAt: Date.now(),
          updatedAt: Date.now(),
        }),
    );

  const archivedId = await insertArchivedField("legacy", "Legacy");
  const secondArchivedId = await insertArchivedField("old-notes", "Old notes");

  const byId = await asAdmin.mutation(api.registrations.importByRegistrationId, {
    eventId: event._id,
    rows: [
      {
        rowNumber: 2,
        registrationId: registration._id,
        answers: {
          "unknown-field-a": "note",
          "unknown-field-b": "note",
          [selectId]: "Extra large",
        },
      },
    ],
  });

  expect(byId.imported).toBe(0);
  expect(byId.failed).toEqual([
    {
      rowNumber: 2,
      email: "",
      reason:
        "Field not found: unknown-field-a; Field not found: unknown-field-b; Shirt must be one of its options: S, M, L",
    },
  ]);

  const byEmail = await asAdmin.mutation(api.registrations.importBatch, {
    eventId: event._id,
    sendConfirmationEmails: false,
    rows: [
      {
        rowNumber: 3,
        attendeeName: "Ana Ngata",
        attendeeEmail: "mixed@example.com",
        answers: {
          [archivedId]: "note",
          [secondArchivedId]: "note",
          "unknown-field-a": "note",
          "unknown-field-b": "note",
          [selectId]: "Extra large",
        },
      },
    ],
  });

  expect(byEmail.imported).toBe(0);
  expect(byEmail.failed).toEqual([
    {
      rowNumber: 3,
      email: "mixed@example.com",
      reason: [
        ...[archivedId, secondArchivedId, "unknown-field-a", "unknown-field-b"]
          .toSorted()
          .map((fieldId) =>
            fieldId.startsWith("unknown-field")
              ? `Field not found: ${fieldId}`
              : `Cannot import an answer for an archived field: ${fieldId}`,
          ),
        "Shirt must be one of its options: S, M, L",
      ].join("; "),
    },
  ]);
});

test("an import row with an answer error also reports answers that exceed the total budget", async () => {
  const { t, event, registration, asAdmin, textId, selectId } = await setUpEventWithFields();
  const fieldIds = [textId, ...(await addTextareaFields(t, event._id, ["Notes", "Access"]))];
  const expectedReason = `Shirt must be one of its options: S, M, L; ${PARTICIPANT_ANSWERS_TOTAL_MESSAGE}`;

  const byEmail = await asAdmin.mutation(api.registrations.importBatch, {
    eventId: event._id,
    sendConfirmationEmails: false,
    rows: [
      {
        rowNumber: 2,
        attendeeName: "Ana Ngata",
        attendeeEmail: "over-budget@example.com",
        answers: { ...answersNear(fieldIds, LAST_AT_BUDGET + 1), [selectId]: "Extra large" },
      },
    ],
  });

  expect(byEmail.failed).toEqual([
    { rowNumber: 2, email: "over-budget@example.com", reason: expectedReason },
  ]);

  await asAdmin.mutation(api.registrations.update, {
    registrationId: registration._id,
    attendeeName: registration.attendeeName,
    attendeeEmail: registration.attendeeEmail,
    checkedIn: false,
    answers: {
      [itemAt(fieldIds, 0)]: "A".repeat(PARTICIPANT_ANSWER_MAX_CHARS),
      [itemAt(fieldIds, 1)]: "B".repeat(PARTICIPANT_ANSWER_MAX_CHARS),
    },
  });

  const byId = await asAdmin.mutation(api.registrations.importByRegistrationId, {
    eventId: event._id,
    rows: [
      {
        rowNumber: 3,
        registrationId: registration._id,
        answers: {
          [itemAt(fieldIds, 2)]: "C".repeat(LAST_AT_BUDGET + 1),
          [selectId]: "Extra large",
        },
      },
    ],
  });

  expect(byId.failed).toEqual([{ rowNumber: 3, email: "", reason: expectedReason }]);
});

test("a phone answer with an extension is refused rather than stored without it", async () => {
  const { t, event, asAdmin } = await setUpEventWithFields();

  const phoneId = await asAdmin.mutation(api.participantFields.create, {
    eventId: event._id,
    label: "Mobile",
    type: "phone",
    required: true,
  });

  await expect(
    registerVerified(t, {
      eventSlug: event.slug,
      attendeeName: "Ana Ngata",
      attendeeEmail: "ana@example.com",
      answers: { [phoneId]: { country: "NZ", text: "021 123 4567 ext 5" } },
    }),
  ).rejects.toThrow("Mobile can't include an extension");
});

test.each(["+800 1234 5678", "+870 773 111 632"])(
  "the non-geographic phone answer %s survives an unrelated edit unchanged",
  async (text) => {
    const { t, event, asAdmin } = await setUpEventWithFields();

    const phoneId = await asAdmin.mutation(api.participantFields.create, {
      eventId: event._id,
      label: "Mobile",
      type: "phone",
      required: true,
    });

    const { registrationId } = await registerVerified(t, {
      eventSlug: event.slug,
      attendeeName: "Ana Ngata",
      attendeeEmail: "ana@example.com",
      answers: { [phoneId]: { country: "NZ", text } },
    });

    const storedPhone = async () => {
      const registration = await t.run(
        async (ctx) => await ctx.db.get("registrations", registrationId),
      );

      return registration?.fieldValues[phoneId]?.value;
    };

    const registered = await storedPhone();

    if (!isPhoneAnswer(registered)) throw new Error("Expected a stored phone answer");

    await asAdmin.mutation(api.registrations.update, {
      registrationId,
      attendeeName: "Ana Ngata-Smith",
      attendeeEmail: "ana@example.com",
      answers: { [phoneId]: phoneInputFromStored(registered) },
    });

    expect(await storedPhone()).toEqual(registered);
  },
);

test("merged option validation rejects a tombstone-only payload that leaves zero active options", async () => {
  const { t, event, asAdmin } = await setUpEventWithFields();

  const fieldId = await asAdmin.mutation(api.participantFields.create, {
    eventId: event._id,
    label: "Size",
    type: "select",
    required: false,
    options: SHIRT_OPTIONS.slice(0, 2),
  });

  await registerVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Ana Ngata",
    attendeeEmail: "ana@example.com",
    answers: { [fieldId]: shirt("s") },
  });

  await asAdmin.mutation(api.participantFields.update, {
    fieldId,
    options: [{ id: "m", label: "M" }],
    optionsRevision: 0,
  });

  await expect(
    asAdmin.mutation(api.participantFields.update, {
      fieldId,
      options: [{ id: "s", label: "S" }],
      optionsRevision: 1,
    }),
  ).rejects.toThrow(SELECT_OPTIONS_REQUIRED_MESSAGE);
});

test("removing and re-adding an answered label in one edit reuses its id", async () => {
  const { t, event, asAdmin } = await setUpEventWithFields();

  const fieldId = await asAdmin.mutation(api.participantFields.create, {
    eventId: event._id,
    label: "Size",
    type: "select",
    required: false,
    options: SHIRT_OPTIONS.slice(0, 2),
  });

  await registerVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Ana Ngata",
    attendeeEmail: "ana@example.com",
    answers: { [fieldId]: shirt("s") },
  });

  await asAdmin.mutation(api.participantFields.update, {
    fieldId,
    options: [
      { id: "m", label: "M" },
      { id: "fresh", label: "S" },
    ],
    optionsRevision: 0,
  });

  const fields = await asAdmin.query(api.participantFields.listForEvent, { eventId: event._id });

  expect(fields.find((field) => field._id === fieldId)?.options).toEqual([
    { id: "m", label: "M" },
    { id: "s", label: "S" },
  ]);
  expect(fields.find((field) => field._id === fieldId)?.optionAnswerCounts).toEqual({ s: 1 });
});

test("zero-count tombstones are pruned and total options including tombstones are capped", async () => {
  const { t, event, asAdmin } = await setUpEventWithFields();

  const fieldId = await asAdmin.mutation(api.participantFields.create, {
    eventId: event._id,
    label: "Size",
    type: "select",
    required: false,
    options: SHIRT_OPTIONS.slice(0, 2),
  });

  const reg = await registerVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Ana Ngata",
    attendeeEmail: "ana@example.com",
    answers: { [fieldId]: shirt("s") },
  });

  await asAdmin.mutation(api.participantFields.update, {
    fieldId,
    options: [{ id: "m", label: "M" }],
    optionsRevision: 0,
  });

  await asAdmin.mutation(api.registrations.remove, { registrationId: reg.registrationId });

  await asAdmin.mutation(api.participantFields.update, {
    fieldId,
    options: [
      { id: "m", label: "M" },
      { id: "l", label: "L" },
    ],
    optionsRevision: 1,
  });

  const pruned = await t.run(async (ctx) => await ctx.db.get("participantFields", fieldId));
  expect(pruned?.options).toEqual([
    { id: "m", label: "M" },
    { id: "l", label: "L" },
  ]);

  const tombstones = Array.from({ length: MAX_PARTICIPANT_FIELD_OPTIONS_TOTAL }, (_, i) => ({
    id: `old-${i}`,
    label: `Old ${i}`,
    removedAt: Date.now(),
  }));

  const optionAnswerCounts = Object.fromEntries(tombstones.map((option) => [option.id, 1]));

  await t.run(async (ctx) => {
    await ctx.db.patch("participantFields", fieldId, {
      options: [{ id: "m", label: "M" }, ...tombstones],
      optionAnswerCounts,
    });
  });

  await expect(
    asAdmin.mutation(api.participantFields.update, {
      fieldId,
      options: [{ id: "m", label: "Medium" }],
      optionsRevision: 2,
    }),
  ).rejects.toThrow(`at most ${MAX_PARTICIPANT_FIELD_OPTIONS_TOTAL} options`);
});

test("re-importing a removed option that was renamed before the sweep accepts its resolved label", async () => {
  const { t, event, asAdmin } = await setUpEventWithFields();

  const fieldId = await asAdmin.mutation(api.participantFields.create, {
    eventId: event._id,
    label: "Size",
    type: "select",
    required: false,
    options: SHIRT_OPTIONS.slice(0, 2),
  });

  const registration = await registerVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Ana Ngata",
    attendeeEmail: "ana@example.com",
    answers: { [fieldId]: shirt("s") },
  });

  await asAdmin.mutation(api.participantFields.update, {
    fieldId,
    options: [
      { id: "s", label: "Small" },
      { id: "m", label: "M" },
    ],
    optionsRevision: 0,
  });

  await asAdmin.mutation(api.participantFields.update, {
    fieldId,
    options: [{ id: "m", label: "M" }],
    optionsRevision: 1,
  });

  const roundTrip = await asAdmin.mutation(api.registrations.importByRegistrationId, {
    eventId: event._id,
    rows: [
      {
        rowNumber: 2,
        registrationId: registration.registrationId,
        answers: { [fieldId]: { unmatchedLabel: " small " } },
      },
    ],
  });

  expect(roundTrip.failed).toEqual([]);
  expect(roundTrip.imported).toBe(1);

  const stored = await t.run(
    async (ctx) => await ctx.db.get("registrations", registration.registrationId),
  );

  expect(stored?.fieldValues[fieldId]?.value).toEqual({ optionId: "s", label: "Small" });
});

test("importing a retained removed option's label keeps it when no active option matches", async () => {
  const { t, event, asAdmin, registration, selectId } = await setUpEventWithFields();

  const retained = { optionId: "xl", label: "Extra large" };

  await t.run(async (ctx) => {
    await ctx.db.patch("participantFields", selectId, {
      options: [...SHIRT_OPTIONS, { id: "xl", label: "Extra large", removedAt: Date.now() }],
    });

    await ctx.db.patch("registrations", registration._id, {
      fieldValues: {
        [selectId]: { labelSnapshot: "Shirt", typeSnapshot: "select", value: retained },
      },
    });
  });

  const storedShirt = async () =>
    await t.run(
      async (ctx) =>
        (await ctx.db.get("registrations", registration._id))?.fieldValues[selectId]?.value,
    );

  const byId = await asAdmin.mutation(api.registrations.importByRegistrationId, {
    eventId: event._id,
    rows: [
      { rowNumber: 2, registrationId: registration._id, answers: { [selectId]: "extra LARGE" } },
    ],
  });

  expect(byId).toEqual({ imported: 1, failed: [] });
  expect(await storedShirt()).toEqual(retained);

  const byEmail = await asAdmin.mutation(api.registrations.importBatch, {
    eventId: event._id,
    sendConfirmationEmails: false,
    rows: [
      {
        rowNumber: 3,
        attendeeName: registration.attendeeName,
        attendeeEmail: registration.attendeeEmail,
        answers: { [selectId]: "Extra large" },
      },
    ],
  });

  expect(byEmail.failed).toEqual([]);
  expect(await storedShirt()).toEqual(retained);
});

test("a taken email is refused when editing a Registration", async () => {
  const { t, event, registration, asAdmin } = await setUpEventWithFields();

  const other = await t.run(async (ctx) => {
    await ctx.db.patch("events", event._id, { allowMultipleRegistrationsPerEmail: false });

    return (await insertRegistration(ctx, { event, email: "bea@example.com" })).registration;
  });

  await expect(
    asAdmin.mutation(api.registrations.update, {
      registrationId: other._id,
      attendeeEmail: registration.attendeeEmail,
    }),
  ).rejects.toThrow("This email is already registered for this event");
});

test("importing by registration ID reports unknown, missing and repeated IDs without applying any row", async () => {
  const { t, event, registration, asAdmin, textId } = await setUpEventWithFields();

  const result = await asAdmin.mutation(api.registrations.importByRegistrationId, {
    eventId: event._id,
    rows: [
      { rowNumber: 2, registrationId: registration._id, answers: { [textId]: "Vegan" } },
      { rowNumber: 3, registrationId: "not-an-id", answers: {} },
      { rowNumber: 4, registrationId: "  ", answers: {} },
      { rowNumber: 5, registrationId: registration._id, answers: {} },
    ],
  });

  expect(result).toEqual({
    imported: 0,
    failed: [
      { rowNumber: 3, email: "", reason: "Unknown registration ID" },
      { rowNumber: 4, email: "", reason: "Missing registration ID" },
      { rowNumber: 5, email: "", reason: "Duplicate registration ID in CSV" },
    ],
  });

  const stored = await t.run(async (ctx) => await ctx.db.get("registrations", registration._id));

  expect(stored?.fieldValues[textId]).toBeUndefined();
});

test("importing a batch reports a repeated email in the CSV", async () => {
  const { t, event, asAdmin } = await setUpEventWithFields();

  await t.run(async (ctx) => {
    await ctx.db.patch("events", event._id, { allowMultipleRegistrationsPerEmail: false });
  });

  const result = await asAdmin.mutation(api.registrations.importBatch, {
    eventId: event._id,
    sendConfirmationEmails: false,
    rows: [
      { rowNumber: 2, attendeeName: "Ana Ngata", attendeeEmail: "ana@example.com", answers: {} },
      { rowNumber: 3, attendeeName: "Ana Again", attendeeEmail: "ANA@example.com", answers: {} },
    ],
  });

  expect(result.failed).toEqual([
    { rowNumber: 3, email: "ana@example.com", reason: "Duplicate email in CSV" },
  ]);
});

test("confirming a Registration for an Event that is gone is a defect", async () => {
  const { t, event } = await setUpEventWithFields();

  await expect(
    t.run(async (ctx) => {
      await ctx.db.delete("events", event._id);
      await confirmRegistration(ctx, {
        event,
        name: "Ana",
        email: "ana@example.com",
        fieldValues: {},
      });
    }),
  ).rejects.toThrow("confirmRegistration runs on an Event read in the same transaction");
});
