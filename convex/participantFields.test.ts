/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import schema from "./schema";
import {
  MAX_PARTICIPANT_FIELDS,
  MAX_PARTICIPANT_FIELDS_TOTAL,
  MAX_PARTICIPANT_FIELD_OPTIONS,
  PARTICIPANT_FIELD_LABEL_MAX_CHARS,
  PARTICIPANT_FIELD_OPTION_MAX_CHARS,
} from "@/shared/limits";
import { insertAdmin, insertEvent, insertOrganization } from "./test/lecternFixtures";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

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

async function insertField(
  ctx: MutationCtx,
  eventId: Id<"events">,
  order: number,
  archivedAt?: number,
): Promise<Doc<"participantFields">> {
  const id = await ctx.db.insert("participantFields", {
    eventId,
    key: `field-${order}`,
    label: `Field ${order}`,
    type: "text",
    filledBy: "participant",
    required: false,
    order,
    answerCount: 0,
    archivedAt,
    updatedAt: Date.now(),
  });

  const field = await ctx.db.get("participantFields", id);

  if (!field) throw new Error("Participant Field was not inserted");

  return field;
}

test("an Event keeps at most the active Participant Field cap", async () => {
  const { t, event, asAdmin } = await setUpEvent();

  await t.run(async (ctx) => {
    for (let order = 0; order < MAX_PARTICIPANT_FIELDS - 1; order += 1) {
      await insertField(ctx, event._id, order);
    }
  });

  await asAdmin.mutation(api.participantFields.create, {
    eventId: event._id,
    label: "Last allowed field",
    type: "text",
    filledBy: "participant",
    required: false,
  });

  await expect(
    asAdmin.mutation(api.participantFields.create, {
      eventId: event._id,
      label: "One field too many",
      type: "text",
      filledBy: "participant",
      required: false,
    }),
  ).rejects.toThrow(
    `An event can have at most ${MAX_PARTICIPANT_FIELDS} active participant fields`,
  );
});

test("archived Participant Fields do not count against the active cap", async () => {
  const { t, event, asAdmin } = await setUpEvent();

  const fields = await t.run(async (ctx) => {
    const active = [];

    for (let order = 0; order < MAX_PARTICIPANT_FIELDS; order += 1) {
      active.push(await insertField(ctx, event._id, order));
    }

    for (let order = MAX_PARTICIPANT_FIELDS; order < MAX_PARTICIPANT_FIELDS + 10; order += 1) {
      await insertField(ctx, event._id, order, Date.now());
    }

    return active;
  });

  await expect(
    asAdmin.mutation(api.participantFields.create, {
      eventId: event._id,
      label: "Blocked while full",
      type: "text",
      filledBy: "participant",
      required: false,
    }),
  ).rejects.toThrow(
    `An event can have at most ${MAX_PARTICIPANT_FIELDS} active participant fields`,
  );

  await asAdmin.mutation(api.participantFields.archive, { fieldId: fields[0]._id });

  await expect(
    asAdmin.mutation(api.participantFields.create, {
      eventId: event._id,
      label: "Allowed after archiving",
      type: "text",
      filledBy: "participant",
      required: false,
    }),
  ).resolves.toBeDefined();
});

test("archived Participant Fields still count against the total cap", async () => {
  const { t, event, asAdmin } = await setUpEvent();

  await t.run(async (ctx) => {
    await insertField(ctx, event._id, 0);

    for (let order = 1; order < MAX_PARTICIPANT_FIELDS_TOTAL; order += 1) {
      await insertField(ctx, event._id, order, Date.now());
    }
  });

  await expect(
    asAdmin.mutation(api.participantFields.create, {
      eventId: event._id,
      label: "Beyond the total cap",
      type: "text",
      filledBy: "participant",
      required: false,
    }),
  ).rejects.toThrow(
    `An event can have at most ${MAX_PARTICIPANT_FIELDS_TOTAL} participant fields, including archived ones`,
  );
});

test("Participant Field labels are capped on create and update", async () => {
  const { event, asAdmin } = await setUpEvent();

  await expect(
    asAdmin.mutation(api.participantFields.create, {
      eventId: event._id,
      label: "x".repeat(PARTICIPANT_FIELD_LABEL_MAX_CHARS + 1),
      type: "text",
      filledBy: "participant",
      required: false,
    }),
  ).rejects.toThrow(
    `Participant field labels can be at most ${PARTICIPANT_FIELD_LABEL_MAX_CHARS} characters`,
  );

  const fieldId = await asAdmin.mutation(api.participantFields.create, {
    eventId: event._id,
    label: "x".repeat(PARTICIPANT_FIELD_LABEL_MAX_CHARS),
    type: "text",
    filledBy: "participant",
    required: false,
  });

  await expect(
    asAdmin.mutation(api.participantFields.update, {
      fieldId,
      label: "x".repeat(PARTICIPANT_FIELD_LABEL_MAX_CHARS + 1),
    }),
  ).rejects.toThrow(
    `Participant field labels can be at most ${PARTICIPANT_FIELD_LABEL_MAX_CHARS} characters`,
  );
});

test("Participant Field options are capped on create and update", async () => {
  const { event, asAdmin } = await setUpEvent();

  const options = Array.from(
    { length: MAX_PARTICIPANT_FIELD_OPTIONS + 1 },
    (_, index) => `Option ${index}`,
  );

  await expect(
    asAdmin.mutation(api.participantFields.create, {
      eventId: event._id,
      label: "Too many options",
      type: "select",
      filledBy: "participant",
      required: false,
      options,
    }),
  ).rejects.toThrow(
    `A participant field can have at most ${MAX_PARTICIPANT_FIELD_OPTIONS} options`,
  );

  const fieldId = await asAdmin.mutation(api.participantFields.create, {
    eventId: event._id,
    label: "Close to the option cap",
    type: "select",
    filledBy: "participant",
    required: false,
    options: options.slice(0, MAX_PARTICIPANT_FIELD_OPTIONS),
  });

  await expect(
    asAdmin.mutation(api.participantFields.update, {
      fieldId,
      options,
    }),
  ).rejects.toThrow(
    `A participant field can have at most ${MAX_PARTICIPANT_FIELD_OPTIONS} options`,
  );
});

test("Participant Field option text is capped on create and update", async () => {
  const { event, asAdmin } = await setUpEvent();
  const longOption = "x".repeat(PARTICIPANT_FIELD_OPTION_MAX_CHARS + 1);

  await expect(
    asAdmin.mutation(api.participantFields.create, {
      eventId: event._id,
      label: "Too long an option",
      type: "select",
      filledBy: "participant",
      required: false,
      options: [longOption],
    }),
  ).rejects.toThrow(
    `Participant field options can be at most ${PARTICIPANT_FIELD_OPTION_MAX_CHARS} characters`,
  );

  const fieldId = await asAdmin.mutation(api.participantFields.create, {
    eventId: event._id,
    label: "Short enough options",
    type: "select",
    filledBy: "participant",
    required: false,
    options: ["x".repeat(PARTICIPANT_FIELD_OPTION_MAX_CHARS)],
  });

  await expect(
    asAdmin.mutation(api.participantFields.update, {
      fieldId,
      options: [longOption],
    }),
  ).rejects.toThrow(
    `Participant field options can be at most ${PARTICIPANT_FIELD_OPTION_MAX_CHARS} characters`,
  );
});

test("archived Participant Fields are restored only while the active cap has room", async () => {
  const { t, event, asAdmin } = await setUpEvent();

  const { firstActive, archived } = await t.run(async (ctx) => {
    const first = await insertField(ctx, event._id, 0);

    for (let order = 1; order < MAX_PARTICIPANT_FIELDS; order += 1) {
      await insertField(ctx, event._id, order);
    }

    return {
      firstActive: first,
      archived: await insertField(ctx, event._id, MAX_PARTICIPANT_FIELDS, Date.now()),
    };
  });

  await expect(
    asAdmin.mutation(api.participantFields.restore, { fieldId: archived._id }),
  ).rejects.toThrow(
    `An event can have at most ${MAX_PARTICIPANT_FIELDS} active participant fields`,
  );

  await asAdmin.mutation(api.participantFields.archive, { fieldId: firstActive._id });
  await asAdmin.mutation(api.participantFields.restore, { fieldId: archived._id });

  const restored = await t.run(async (ctx) => await ctx.db.get("participantFields", archived._id));

  expect(restored?.archivedAt).toBeUndefined();
});
