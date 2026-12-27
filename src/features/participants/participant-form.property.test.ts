/// <reference types="vite/client" />
import { it } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as Effect from "effect/Effect";
import { beforeAll, expect } from "vite-plus/test";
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
import { participantSchema } from "@/features/participants/participant-form";
import { convexErrorMessage } from "@/shared/convex-error";
import { PARTICIPANT_ANSWER_MAX_CHARS, PARTICIPANT_ANSWERS_TOTAL_MAX_CHARS } from "@/shared/limits";
import type { ParticipantAnswerInput } from "@/shared/participant-answers";
import type { ParticipantFieldType } from "@/shared/participant-fields";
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

const OPTIONS = [
  { id: "yes", label: "Yes" },
  { id: "removed", label: "Removed", removedAt: 1 },
];

const answeredQuestion = anyOf<{ type: ParticipantFieldType; answer: ParticipantAnswerInput }>([
  Arbitrary.all({
    type: oneOf(["text", "textarea"]),
    answer: anyOf([typedText, aroundLimit(PARTICIPANT_ANSWER_MAX_CHARS)]),
  }),
  Arbitrary.all({ type: oneOf(["checkbox"]), answer: oneOf([true, false]) }),
  Arbitrary.all({
    type: oneOf(["phone"]),
    answer: Arbitrary.all({
      country: oneOf(["NZ", "GB"]),
      text: anyOf([typedLine, oneOf(["021 123 4567", "'+64 21 123 4567", "021 123 4567 x9"])]),
    }),
  }),
  Arbitrary.all({
    type: oneOf(["select"]),
    answer: Arbitrary.all({
      optionId: oneOf(["yes", "removed", "unknown", ""]),
      label: oneOf(["Yes", ""]),
    }),
  }),
]);

const question = Arbitrary.all({ required: oneOf([true, false]), question: answeredQuestion });

const ANSWER_WITH_ROOM = "👍".repeat(800);

const answersAroundTotal = aroundLimit(
  PARTICIPANT_ANSWERS_TOTAL_MAX_CHARS - 2 * ANSWER_WITH_ROOM.length,
).pipe(
  Arbitrary.map((last) =>
    [ANSWER_WITH_ROOM, ANSWER_WITH_ROOM, last].map((answer) => ({
      required: true,
      question: { type: "text" as const, answer },
    })),
  ),
);

let t: TestConvexApp;

beforeAll(() => {
  t = convexTest(schema, modules);
});

it.effect.prop(
  "the server accepts exactly what the edit form accepts, and gives one of its reasons if not",
  {
    name: anyOf([typedText, storedName(typedText), storedName(typedText)]),
    email: anyOf([typedText, typedEmail, typedEmail, typedEmail]),
    questions: anyOf([Arbitrary.array(question, { maxLength: 3 }), answersAroundTotal]),
  },
  ({ name, email, questions }) =>
    Effect.promise(async () => {
      const { registrationId, subject, answers, eventId } = await t.run(async (ctx) => {
        await deleteAllDocuments(ctx);

        const organization = await insertOrganization(ctx);
        const event = await insertEvent(ctx, { orgId: organization._id });
        const { user } = await insertAdmin(ctx, organization._id);
        const { registration } = await insertRegistration(ctx, { event });
        const answered: Record<string, ParticipantAnswerInput> = {};

        for (const [order, { required, question: asked }] of questions.entries()) {
          const fieldId = await ctx.db.insert("participantFields", {
            eventId: event._id,
            key: `field-${order + 1}`,
            label: `Question ${order + 1}`,
            type: asked.type,
            required,
            options: asked.type === "select" ? OPTIONS : undefined,
            order,
            answerCount: 0,
            optionAnswerCounts: {},
            optionsRevision: 0,
            updatedAt: 0,
          });

          answered[fieldId] = asked.answer;
        }

        return {
          registrationId: registration._id,
          subject: user.subject,
          answers: answered,
          eventId: event._id,
        };
      });

      const admin = t.withIdentity({ subject });
      const fields = await admin.query(api.participantFields.listForParticipantTable, { eventId });

      const form = participantSchema(fields).safeParse({
        attendeeName: name,
        attendeeEmail: email,
        sessionCheckIns: {},
        answers,
      });

      let refusal: string | null = null;

      try {
        await admin.mutation(api.registrations.update, {
          registrationId,
          attendeeName: name,
          attendeeEmail: email,
          answers,
        });
      } catch (cause) {
        refusal = convexErrorMessage(cause) ?? String(cause);
      }

      if (form.success) {
        expect(refusal).toBeNull();
      } else {
        expect(form.error.issues.map(({ message }) => message)).toContain(refusal);
      }
    }),
  propertyOptions(100),
);
