/// <reference types="vite/client" />
import { it } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import { beforeAll, expect, vi } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
import schema from "@/convex/schema";
import { convexTest } from "@/convex/test/convexTest.testHelper";
import {
  deleteAllDocuments,
  insertAdmin,
  insertEvent,
  insertOrganization,
  insertRegistration,
} from "@/convex/test/huiaFixtures.testHelper";
import type { TestConvexApp } from "@/convex/test/huiaFixtures.testHelper";
import { buildParticipantsCsv } from "@/features/participants/participant-csv";
import type { CsvRegistration } from "@/features/participants/participant-csv";
import { autoMappings, buildRows } from "@/features/participants/participant-import";
import { csvBlob, parseCsvFile } from "@/lib/csv";
import { TestFileReader } from "@/lib/csv-test-helper";
import { shouldNeverHappen } from "@/shared/defects";
import { asId } from "@/shared/ids";
import { PARTICIPANT_ANSWER_MAX_CHARS } from "@/shared/limits";
import { answersExceedTotal, participantAnswerError } from "@/shared/participant-answers";
import type { ParticipantAnswerInput } from "@/shared/participant-answers";
import {
  participantFieldLabelSchema,
  participantFieldOptionsSchema,
} from "@/shared/participant-fields";
import type { ParticipantFieldOption, ParticipantFieldType } from "@/shared/participant-fields";
import { FALLBACK_COUNTRY } from "@/shared/phone";
import {
  anyOf,
  aroundLimit,
  oneOf,
  propertyOptions,
  storedName,
  typedEmail,
  typedLine,
  typedText,
} from "@/shared/typed-text-test-helper";

const modules = import.meta.glob(["/convex/**/*.ts", "!/convex/**/*.test.ts"]);

type Question = {
  type: ParticipantFieldType;
  answer: ParticipantAnswerInput;
  options?: ParticipantFieldOption[];
};

const textQuestion = Arbitrary.all({
  type: oneOf(["text", "textarea"]),
  answer: anyOf([typedText, typedText, typedText, aroundLimit(PARTICIPANT_ANSWER_MAX_CHARS)]),
});

const tickedOrUntickedQuestion = Arbitrary.all({
  type: oneOf(["checkbox"]),
  answer: oneOf([true, false]),
});

const phoneQuestion = Arbitrary.all({
  type: oneOf(["phone"]),
  answer: Arbitrary.all({
    country: oneOf(["NZ", "GB", "US"]),
    text: oneOf(["021 123 4567", "+64 9 123 4567", "+1 212-555-0123", "020 7946 0958", ""]),
  }),
});

const selectQuestion = Arbitrary.all({
  type: oneOf(["select"]),
  labels: Arbitrary.array(typedLine, { minLength: 1, maxLength: 4 }),
  laterRemoved: oneOf([false, true]),
}).pipe(
  Arbitrary.map(({ type, labels, laterRemoved }) => {
    const parsed = participantFieldOptionsSchema.safeParse(
      labels.map((label, index) => ({ id: `option-${index}`, label })),
    );

    const [chosen, ...others] = parsed.data ?? [];

    return {
      type,
      answer: chosen ? { optionId: chosen.id, label: chosen.label } : null,
      options: chosen
        ? [laterRemoved ? { ...chosen, removedAt: 1 } : chosen, ...others]
        : [{ id: "only", label: "Only" }],
    };
  }),
);

const question = Arbitrary.all({
  label: anyOf([
    typedLine,
    typedLine,
    oneOf(["Name", "Email", "Checked in", "Discount code", "Registration ID", "Dietary needs"]),
  ]).pipe(
    Arbitrary.map((label) => participantFieldLabelSchema.safeParse(label).data ?? "Question"),
  ),
  required: oneOf([false]),
  addedAfterRegistering: oneOf([false, false, true]),
  question: anyOf<Question>([
    textQuestion,
    textQuestion,
    tickedOrUntickedQuestion,
    phoneQuestion,
    selectQuestion,
  ]),
}).pipe(Arbitrary.map(({ question: kind, ...rest }) => ({ ...rest, ...kind })));

function lettersAndDigits(label: string) {
  return label
    .normalize("NFC")
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{M}\p{N}]/gu, "");
}

function haveDistinctWords(questions: readonly { label: string }[]) {
  const labels = questions.filter(({ label }) => lettersAndDigits(label) !== "");

  return new Set(labels.map(({ label }) => lettersAndDigits(label))).size === labels.length;
}

function areAccepted(questions: readonly (Question & { label: string; required: boolean })[]) {
  return (
    !answersExceedTotal(questions.map(({ answer }) => answer)) &&
    questions.every(
      ({ answer, ...field }) =>
        participantAnswerError({ _id: asId<"participantFields">("question"), ...field }, answer, {
          archived: true,
        }) === null,
    )
  );
}

const questionsWithAnswers = Arbitrary.array(question, { minLength: 1, maxLength: 4 }).pipe(
  Arbitrary.filter((questions) => haveDistinctWords(questions) && areAccepted(questions)),
);

function withoutBlankAnswers(row: CsvRegistration) {
  const given = Object.entries(row.fieldValues).filter(([, answer]) => answer?.value !== null);

  return { ...row, fieldValues: Object.fromEntries(given) };
}

let t: TestConvexApp;

beforeAll(() => {
  t = convexTest(schema, modules);
  vi.stubGlobal("FileReader", TestFileReader);
});

it.effect.prop(
  "importing an unedited participant export changes nothing",
  {
    name: storedName(typedText),
    email: typedEmail,
    questions: questionsWithAnswers,
    withRegistrationId: oneOf([true, false]),
  },
  ({ name, email, questions, withRegistrationId }) =>
    Effect.promise(async () => {
      const ordered = questions.map((asked, order) => ({ ...asked, order }));

      const { eventId, registrationId, subject } = await t.run(async (ctx) => {
        await deleteAllDocuments(ctx);

        const organization = await insertOrganization(ctx);
        const event = await insertEvent(ctx, { orgId: organization._id });
        const { user } = await insertAdmin(ctx, organization._id);
        const { registration } = await insertRegistration(ctx, { event });

        return { eventId: event._id, registrationId: registration._id, subject: user.subject };
      });

      const admin = t.withIdentity({ subject });

      const addQuestions = async (added: typeof ordered) =>
        await t.run(async (ctx) => {
          const answers: Record<string, ParticipantAnswerInput> = {};

          for (const { order, label, type, required, options, answer } of added) {
            const fieldId = await ctx.db.insert("participantFields", {
              label,
              type,
              required,
              options: options?.map((option) => ({ id: option.id, label: option.label })),
              eventId,
              key: `field-${order + 1}`,
              order,
              answerCount: 0,
              optionAnswerCounts: {},
              optionsRevision: 0,
              updatedAt: 0,
            });

            answers[fieldId] = answer;
          }

          return answers;
        });

      const answers = await addQuestions(
        ordered.filter(({ addedAfterRegistering }) => !addedAfterRegistering),
      );

      await admin.mutation(api.registrations.update, {
        registrationId,
        attendeeName: name,
        attendeeEmail: email,
        answers,
      });

      await addQuestions(ordered.filter(({ addedAfterRegistering }) => addedAfterRegistering));

      await t.run(async (ctx) => {
        for await (const { _id, order } of ctx.db.query("participantFields")) {
          await ctx.db.patch("participantFields", _id, { options: questions[order]?.options });
        }
      });

      const readExport = async () => {
        const fields = await admin.query(api.participantFields.listForParticipantTable, {
          eventId,
        });

        const rows = await admin.query(api.registrations.exportByIds, {
          eventId,
          registrationIds: [registrationId],
        });

        return { fields, rows, csv: buildParticipantsCsv(rows, fields, "Pacific/Auckland") };
      };

      const before = await readExport();
      const parsed = await parseCsvFile(new File([csvBlob(before.csv)], "participants.csv"));

      if (Result.isFailure(parsed)) shouldNeverHappen(parsed.failure.message);

      const mappings = autoMappings(parsed.success.headers, before.fields);
      const rows = buildRows(parsed.success, mappings, before.fields, FALLBACK_COUNTRY);
      const named = before.fields.filter(({ label }) => lettersAndDigits(label) !== "");

      expect(rows.map(({ answers: imported }) => Object.keys(imported))).toEqual([
        expect.arrayContaining(named.map(({ _id }) => _id)),
      ]);

      const { failed } = withRegistrationId
        ? await admin.mutation(api.registrations.importByRegistrationId, {
            eventId,
            rows: rows.map(({ rowNumber, registrationId: id, answers: imported }) => ({
              rowNumber,
              registrationId: id,
              answers: imported,
            })),
          })
        : await admin.mutation(api.registrations.importBatch, {
            eventId,
            sendConfirmationEmails: false,
            rows: rows.map(({ rowNumber, attendeeName, attendeeEmail, answers: imported }) => ({
              rowNumber,
              attendeeName,
              attendeeEmail,
              answers: imported,
            })),
          });

      expect(failed).toEqual([]);

      const after = await readExport();

      expect(after.rows.map(withoutBlankAnswers)).toEqual(before.rows.map(withoutBlankAnswers));
      expect(after.csv).toBe(before.csv);
    }),
  propertyOptions(40),
);
