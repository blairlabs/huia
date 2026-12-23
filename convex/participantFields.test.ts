/// <reference types="vite/client" />
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { expect, test } from "vite-plus/test";
import { api, internal } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import schema from "@/convex/schema";
import {
  MAX_PARTICIPANT_FIELDS,
  MAX_PARTICIPANT_FIELDS_TOTAL,
  MAX_PARTICIPANT_FIELD_OPTIONS,
  PARTICIPANT_FIELD_LABEL_MAX_CHARS,
  PARTICIPANT_FIELD_OPTION_MAX_CHARS,
} from "@/shared/limits";
import {
  insertAdmin,
  insertEvent,
  insertOrganization,
  insertRegistration,
} from "@/convex/test/huiaFixtures";
import { itemAt } from "@/shared/item-at-test-helper";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

async function setUpEvent() {
  const t = convexTest(schema, modules);

  const { event, user } = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);
    const seededEvent = await insertEvent(ctx, { orgId: organization._id });
    const { user: seededAdmin } = await insertAdmin(ctx, organization._id);

    return { event: seededEvent, user: seededAdmin };
  });

  return { t, event, user, asAdmin: t.withIdentity({ subject: user.subject }) };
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
    required: false,
    order,
    optionAnswerCounts: {},
    optionsRevision: 0,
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
    required: false,
  });

  await expect(
    asAdmin.mutation(api.participantFields.create, {
      eventId: event._id,
      label: "One field too many",
      type: "text",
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
      required: false,
    }),
  ).rejects.toThrow(
    `An event can have at most ${MAX_PARTICIPANT_FIELDS} active participant fields`,
  );

  await asAdmin.mutation(api.participantFields.archive, { fieldId: itemAt(fields, 0)._id });

  await expect(
    asAdmin.mutation(api.participantFields.create, {
      eventId: event._id,
      label: "Allowed after archiving",
      type: "text",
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
      required: false,
    }),
  ).rejects.toThrow(
    `Participant field labels can be at most ${PARTICIPANT_FIELD_LABEL_MAX_CHARS} characters`,
  );

  const fieldId = await asAdmin.mutation(api.participantFields.create, {
    eventId: event._id,
    label: "x".repeat(PARTICIPANT_FIELD_LABEL_MAX_CHARS),
    type: "text",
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

  const options = Array.from({ length: MAX_PARTICIPANT_FIELD_OPTIONS + 1 }, (_, index) => ({
    id: `option-${index}`,
    label: `Option ${index}`,
  }));

  await expect(
    asAdmin.mutation(api.participantFields.create, {
      eventId: event._id,
      label: "Too many options",
      type: "select",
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
  const longOption = { id: "long", label: "x".repeat(PARTICIPANT_FIELD_OPTION_MAX_CHARS + 1) };

  await expect(
    asAdmin.mutation(api.participantFields.create, {
      eventId: event._id,
      label: "Too long an option",
      type: "select",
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
    required: false,
    options: [{ id: "long", label: "x".repeat(PARTICIPANT_FIELD_OPTION_MAX_CHARS) }],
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
  const { t, event, user, asAdmin } = await setUpEvent();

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

  const auditsAfterRefusedRestore = await t.run(
    async (ctx) => await ctx.db.query("auditLog").take(1),
  );

  expect(auditsAfterRefusedRestore).toEqual([]);

  await asAdmin.mutation(api.participantFields.archive, { fieldId: firstActive._id });
  await asAdmin.mutation(api.participantFields.restore, { fieldId: archived._id });

  const restored = await t.run(async (ctx) => await ctx.db.get("participantFields", archived._id));

  expect(restored?.archivedAt).toBeUndefined();

  const audits = await t.run(async (ctx) => await ctx.db.query("auditLog").order("desc").take(3));

  expect(audits.map(({ action }) => action)).toEqual([
    "Restored participant field",
    "Archived participant field",
  ]);
  expect(audits[0]).toMatchObject({
    actorId: user._id,
    eventId: event._id,
    targets: [expect.objectContaining({ id: archived._id })],
  });
});

test("reordered Participant Fields reach the public registration form in the new order", async () => {
  const { t, event, asAdmin } = await setUpEvent();

  const [first, archived, second, third] = await t.run(async (ctx) => [
    await insertField(ctx, event._id, 0),
    await insertField(ctx, event._id, 1, Date.now()),
    await insertField(ctx, event._id, 2),
    await insertField(ctx, event._id, 3),
  ]);

  await asAdmin.mutation(api.participantFields.reorder, {
    eventId: event._id,
    fieldIds: [third._id, first._id, second._id],
  });

  const publicEvent = await t.query(api.events.queries.getPublic, { eventSlug: event.slug });
  expect(publicEvent?.fields.map((field) => field._id)).toEqual([third._id, first._id, second._id]);

  const managed = await asAdmin.query(api.participantFields.listForEvent, { eventId: event._id });
  expect(managed.map((field) => field._id)).toEqual([
    third._id,
    first._id,
    second._id,
    archived._id,
  ]);

  const compose = await asAdmin.query(api.communications.campaigns.composeData, {
    eventId: event._id,
  });

  expect(compose?.variables.map((variable) => variable.key)).toEqual([
    "name",
    "email",
    third.key,
    first.key,
    second.key,
  ]);
});

test("a Participant Field reorder must list exactly the Event's active fields", async () => {
  const { t, event, asAdmin } = await setUpEvent();

  const [first, archived, second] = await t.run(async (ctx) => [
    await insertField(ctx, event._id, 0),
    await insertField(ctx, event._id, 1, Date.now()),
    await insertField(ctx, event._id, 2),
  ]);

  const otherEventField = await t.run(async (ctx) => {
    const otherEvent = await insertEvent(ctx, { orgId: event.orgId });

    return await insertField(ctx, otherEvent._id, 0);
  });

  for (const [fieldIds, problems] of [
    [[second._id], `missing [${first._id}]`],
    [
      [second._id, otherEventField._id],
      `missing [${first._id}]; unexpected [${otherEventField._id}]`,
    ],
    [[second._id, archived._id], `missing [${first._id}]; unexpected [${archived._id}]`],
    [[first._id, first._id], `missing [${second._id}]; repeated [${first._id}]`],
  ] as const) {
    await expect(
      asAdmin.mutation(api.participantFields.reorder, {
        eventId: event._id,
        fieldIds: [...fieldIds],
      }),
    ).rejects.toThrow(`fieldIds must list every active participant field once: ${problems}`);
  }
});

test("only the Event's Organisation can reorder its Participant Fields", async () => {
  const { t, event } = await setUpEvent();

  const { first, second, outsider } = await t.run(async (ctx) => {
    const otherOrganization = await insertOrganization(ctx);
    const { user } = await insertAdmin(ctx, otherOrganization._id);

    return {
      first: await insertField(ctx, event._id, 0),
      second: await insertField(ctx, event._id, 1),
      outsider: user,
    };
  });

  await expect(
    t.withIdentity({ subject: outsider.subject }).mutation(api.participantFields.reorder, {
      eventId: event._id,
      fieldIds: [second._id, first._id],
    }),
  ).rejects.toThrow("You do not have access to this organisation");
});

async function insertAnsweredSelectField(t: ReturnType<typeof convexTest>, eventId: Id<"events">) {
  return await t.run(async (ctx) => {
    const event = await ctx.db.get("events", eventId);

    if (!event) throw new Error("Expected the seeded Event");

    const fieldId = await ctx.db.insert("participantFields", {
      eventId,
      key: "size",
      label: "Size",
      type: "select",
      required: false,
      options: [{ id: "s", label: "S" }],
      order: 0,
      optionAnswerCounts: { s: 105 },
      optionsRevision: 0,
      answerCount: 105,
      updatedAt: Date.now(),
    });

    for (let index = 0; index < 105; index += 1) {
      await insertRegistration(ctx, {
        event,
        email: `person${index}@example.com`,
        fieldValues: {
          [fieldId]: {
            labelSnapshot: "Size",
            typeSnapshot: "select",
            value: { optionId: "s", label: "S" },
          },
        },
      });
    }

    return fieldId;
  });
}

test("renaming an answered option relabels every Registration across pages", async () => {
  const { t, event, asAdmin } = await setUpEvent();
  const fieldId = await insertAnsweredSelectField(t, event._id);

  await asAdmin.mutation(api.participantFields.update, {
    fieldId,
    options: [{ id: "s", label: "Small" }],
    optionsRevision: 0,
  });
  await t.finishAllScheduledFunctions(() => {});

  const labels = await t.run(async (ctx) =>
    (
      await ctx.db
        .query("registrations")
        .withIndex("by_event", (q) => q.eq("eventId", event._id))
        .take(200)
    ).map((registration) => registration.fieldValues[fieldId]?.value),
  );

  expect(labels).toEqual(Array.from({ length: 105 }, () => ({ optionId: "s", label: "Small" })));
});

test("a relabel batch that cannot run fails instead of retrying quietly", async () => {
  const { t, event } = await setUpEvent();
  const fieldId = await insertAnsweredSelectField(t, event._id);

  await expect(
    t.mutation(internal.participantFields.relabelAnswers, {
      fieldId,
      paginationOpts: { numItems: 100, cursor: "not-a-cursor" },
    }),
  ).rejects.toThrow("not-a-cursor");

  const scheduled = await t.run(
    async (ctx) => await ctx.db.system.query("_scheduled_functions").take(5),
  );

  expect(scheduled).toEqual([]);
});
