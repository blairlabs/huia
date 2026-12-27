/// <reference types="vite/client" />
import { expect, test } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { QueryCtx } from "@/convex/_generated/server";
import type { FieldValues } from "@/convex/lib/registrations";
import schema from "@/convex/schema";
import { convexTest } from "@/convex/test/convexTest.testHelper";
import {
  insertAdmin,
  insertEvent,
  insertOrganization,
  insertRegistration,
} from "@/convex/test/huiaFixtures.testHelper";
import { seededRandom } from "@/convex/test/seededRandom.testHelper";
import { answerHasValue, isSelectAnswer } from "@/shared/participant-answers";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

const OPTIONS = ["a", "b", "c"].map((id) => ({ id, label: id.toUpperCase() }));

/** An answer stored before its option was removed from the Participant Field. */
const REMOVED_OPTION = { optionId: "removed", label: "Removed" };

type FieldSpec = {
  key: string;
  type: "select" | "text" | "checkbox";
  archived?: boolean;
};

const FIELDS: FieldSpec[] = [
  { key: "shirt", type: "select" },
  { key: "meal", type: "select" },
  { key: "notes", type: "text" },
  { key: "photos", type: "checkbox" },
  { key: "old-size", type: "select", archived: true },
  { key: "old-notes", type: "text", archived: true },
];

const PEOPLE = 12;

/** Every Event in this file stays far below this, so one `take` reads all of its rows. */
const ROW_BOUND = 200;

type AnswerCounts = Record<string, { answers: number; options: Record<string, number> }>;

type Limits = NonNullable<Parameters<typeof convexTest>[2]>["transactionLimits"];

async function setUpEvent(specs: FieldSpec[], transactionLimits?: Limits) {
  const t = convexTest(schema, modules, { transactionLimits });

  const seeded = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);
    const event = await insertEvent(ctx, { orgId: organization._id });
    const { user } = await insertAdmin(ctx, organization._id);

    const fields = await Promise.all(
      specs.map(async (spec, order) => ({
        ...spec,
        id: await ctx.db.insert("participantFields", {
          eventId: event._id,
          key: spec.key,
          label: spec.key,
          type: spec.type,
          required: false,
          options: spec.type === "select" ? OPTIONS : undefined,
          order,
          archivedAt: spec.archived ? Date.now() : undefined,
          answerCount: 0,
          optionAnswerCounts: {},
          optionsRevision: 0,
          updatedAt: Date.now(),
        }),
      })),
    );

    return { event, user, fields };
  });

  return { t, ...seeded, asAdmin: t.withIdentity({ subject: seeded.user.subject }) };
}

async function eventRegistrations(ctx: QueryCtx, eventId: Id<"events">) {
  return await ctx.db
    .query("registrations")
    .withIndex("by_event", (q) => q.eq("eventId", eventId))
    .take(ROW_BOUND);
}

async function eventFields(ctx: QueryCtx, eventId: Id<"events">) {
  return await ctx.db
    .query("participantFields")
    .withIndex("by_event", (q) => q.eq("eventId", eventId))
    .take(ROW_BOUND);
}

function storedCounts(fields: Doc<"participantFields">[]): AnswerCounts {
  return Object.fromEntries(
    fields.map((field) => [
      field.key,
      { answers: field.answerCount, options: field.optionAnswerCounts },
    ]),
  );
}

/** Count every Participant Field's answers from the Registrations themselves. */
function recount(
  fields: Doc<"participantFields">[],
  registrations: Doc<"registrations">[],
): AnswerCounts {
  return Object.fromEntries(
    fields.map((field) => {
      const values = registrations.map(
        (registration) => registration.fieldValues[field._id]?.value,
      );

      const options: Record<string, number> = {};

      for (const value of values) {
        if (isSelectAnswer(value) && value.optionId !== "") {
          options[value.optionId] = (options[value.optionId] ?? 0) + 1;
        }
      }

      return [
        field.key,
        { answers: values.filter((value) => answerHasValue(value)).length, options },
      ];
    }),
  );
}

/** Run random bulk imports and deletes on one Event, comparing the stored counts with a recount after each, and return how often each case came up. */
async function runBulkOperations(seed: number) {
  const random = seededRandom(seed);
  const { t, event, asAdmin, fields } = await setUpEvent(FIELDS);

  const active = fields.filter((field) => !field.archived);

  const seen = {
    rejectedById: 0,
    updatedById: 0,
    rejectedByEmail: 0,
    updatedByEmail: 0,
    created: 0,
    deleted: 0,
  };

  let nextPerson = PEOPLE;

  const pick = <T>(items: readonly [T, ...T[]]): T =>
    items[Math.floor(random() * items.length)] ?? items[0];

  /** A random answer, a quarter of them blank, which clears a stored answer. */
  function randomAnswer(type: FieldSpec["type"]) {
    if (random() < 0.25) return type === "text" ? "" : null;

    if (type === "checkbox") return true;

    if (type === "text") return `Note ${Math.floor(random() * 5)}`;

    const id = pick(["a", "b", "c"]);

    return { optionId: id, label: id.toUpperCase() };
  }

  /** Random answers to about two thirds of `questions`; the rest are left out, as unmapped columns are. */
  function randomAnswers(questions: typeof fields) {
    return Object.fromEntries(
      questions
        .filter(() => random() < 0.66)
        .map((question) => [question.id, randomAnswer(question.type)]),
    );
  }

  async function importById(chosen: Doc<"registrations">[]) {
    const rejectedRows =
      random() < 0.25 ? [{ rowNumber: 99, registrationId: "unknown", answers: {} }] : [];

    const result = await asAdmin.mutation(api.registrations.importByRegistrationId, {
      eventId: event._id,
      rows: [
        ...chosen.map((registration, index) => ({
          rowNumber: index + 2,
          registrationId: registration._id,
          answers: randomAnswers(fields),
        })),
        ...rejectedRows,
      ],
    });

    seen.rejectedById += result.failed.length;
    seen.updatedById += result.imported;

    return result.failed.filter((row) => row.rowNumber !== 99);
  }

  async function importByEmail(chosen: Doc<"registrations">[]) {
    const added = [nextPerson, nextPerson + 1].map((person) => `p${person}@example.com`);
    nextPerson += 2;

    const emails = [...chosen.map((registration) => registration.attendeeEmail), ...added];

    const result = await asAdmin.mutation(api.registrations.importBatch, {
      eventId: event._id,
      sendConfirmationEmails: false,
      rows: emails.map((attendeeEmail, index) => ({
        rowNumber: index + 2,
        attendeeName: "Imported Participant",
        attendeeEmail,
        answers: {
          ...randomAnswers(active),
          ...(random() < 0.2 ? { "unknown-field": "note" } : null),
        },
      })),
    });

    seen.rejectedByEmail += result.failed.length;
    seen.updatedByEmail += result.updated.length;
    seen.created += result.created.length;

    return result.failed.filter((row) => row.reason !== "Field not found: unknown-field");
  }

  async function deleteSome(chosen: Doc<"registrations">[]) {
    const registrationIds = chosen.slice(0, 3).map((registration) => registration._id);

    await asAdmin.mutation(api.registrations.removeMany, { registrationIds });
    seen.deleted += registrationIds.length;

    return [];
  }

  await t.run(async (ctx) => {
    const registrations: Doc<"registrations">[] = [];

    for (let person = 0; person < PEOPLE; person += 1) {
      const fieldValues: FieldValues = Object.fromEntries(
        fields.map((field) => [
          field.id,
          {
            labelSnapshot: field.key,
            typeSnapshot: field.type,
            value:
              field.type === "select" && random() < 0.3 ? REMOVED_OPTION : randomAnswer(field.type),
          },
        ]),
      );

      const { registration } = await insertRegistration(ctx, {
        event,
        email: `p${person}@example.com`,
        fieldValues,
      });

      registrations.push(registration);
    }

    const current = await eventFields(ctx, event._id);
    const counts = recount(current, registrations);

    for (const field of current) {
      await ctx.db.patch("participantFields", field._id, {
        answerCount: counts[field.key]?.answers ?? 0,
        optionAnswerCounts: counts[field.key]?.options ?? {},
      });
    }
  });

  for (let step = 0; step < 20; step += 1) {
    const chosen = (await t.run(async (ctx) => await eventRegistrations(ctx, event._id))).filter(
      () => random() < 0.6,
    );

    const operation = pick([importById, importById, importByEmail, importByEmail, deleteSome]);
    const unexpectedFailures = await operation(chosen);

    const counts = await t.run(async (ctx) => {
      const current = await eventFields(ctx, event._id);

      return {
        stored: storedCounts(current),
        actual: recount(current, await eventRegistrations(ctx, event._id)),
      };
    });

    expect({
      seed,
      step,
      operation: operation.name,
      unexpectedFailures,
      counts: counts.stored,
    }).toEqual({
      seed,
      step,
      operation: operation.name,
      unexpectedFailures: [],
      counts: counts.actual,
    });
  }

  return seen;
}

test("bulk imports and deletes keep each question's answer counts equal to a recount", async () => {
  const runs = [];

  for (const seed of [1, 2, 3, 4, 5, 6]) runs.push(await runBulkOperations(seed));

  const cases = {
    rejectedById: runs.some((seen) => seen.rejectedById > 0),
    updatedById: runs.some((seen) => seen.updatedById > 0),
    rejectedByEmail: runs.some((seen) => seen.rejectedByEmail > 0),
    updatedByEmail: runs.some((seen) => seen.updatedByEmail > 0),
    created: runs.some((seen) => seen.created > 0),
    deleted: runs.some((seen) => seen.deleted > 0),
  };

  expect(cases).toEqual({
    rejectedById: true,
    updatedById: true,
    rejectedByEmail: true,
    updatedByEmail: true,
    created: true,
    deleted: true,
  });
});

test("bulk imports and deletes write each question's counts once, however many rows change it", async () => {
  const questions = 20;
  const rows = 40;

  const specs = Array.from({ length: questions }, (_, index) => ({
    key: `q-${index}`,
    type: "text" as const,
  }));

  /** One write per question, plus at most six per row for the Registration, its Ticket, counts and audit records. */
  const { t, event, asAdmin, fields } = await setUpEvent(specs, {
    documentsWritten: questions + rows * 6 + 20,
  });

  const registrations = await t.run(async (ctx) => {
    const inserted = [];

    for (let person = 0; person < rows; person += 1) {
      const { registration } = await insertRegistration(ctx, {
        event,
        email: `p${person}@example.com`,
      });

      inserted.push(registration);
    }

    return inserted;
  });

  const answers = (value: string) => Object.fromEntries(fields.map((field) => [field.id, value]));

  const answerCounts = async () =>
    await t.run(async (ctx) =>
      (await eventFields(ctx, event._id)).map((field) => field.answerCount),
    );

  await asAdmin.mutation(api.registrations.importByRegistrationId, {
    eventId: event._id,
    rows: registrations.map((registration, index) => ({
      rowNumber: index + 2,
      registrationId: registration._id,
      answers: answers("Yes"),
    })),
  });
  expect(await answerCounts()).toEqual(fields.map(() => rows));

  await asAdmin.mutation(api.registrations.importBatch, {
    eventId: event._id,
    sendConfirmationEmails: false,
    rows: registrations.map((registration, index) => ({
      rowNumber: index + 2,
      attendeeName: registration.attendeeName,
      attendeeEmail: registration.attendeeEmail,
      answers: answers(""),
    })),
  });
  expect(await answerCounts()).toEqual(fields.map(() => 0));

  await asAdmin.mutation(api.registrations.importByRegistrationId, {
    eventId: event._id,
    rows: registrations.map((registration, index) => ({
      rowNumber: index + 2,
      registrationId: registration._id,
      answers: answers("Yes"),
    })),
  });

  await asAdmin.mutation(api.registrations.removeMany, {
    registrationIds: registrations.map((registration) => registration._id),
  });
  expect(await answerCounts()).toEqual(fields.map(() => 0));
});
