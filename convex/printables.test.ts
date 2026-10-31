/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";
import { defaultConfigForKind } from "@/shared/printable-defaults";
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

test("an Event keeps several named printables of the same kind", async () => {
  const { event, asAdmin } = await setUpEvent();

  await asAdmin.mutation(api.printables.createTemplate, {
    eventId: event._id,
    name: "Delegate badges",
    ...defaultConfigForKind("badge"),
  });

  await asAdmin.mutation(api.printables.createTemplate, {
    eventId: event._id,
    name: "Chair badges",
    ...defaultConfigForKind("badge"),
  });

  await asAdmin.mutation(api.printables.createTemplate, {
    eventId: event._id,
    name: "Country tents",
    ...defaultConfigForKind("tentA4"),
  });

  const templates = await asAdmin.query(api.printables.listTemplates, { eventId: event._id });

  expect(templates.map(({ name, kind }) => ({ name, kind }))).toEqual([
    { name: "Chair badges", kind: "badge" },
    { name: "Country tents", kind: "tentA4" },
    { name: "Delegate badges", kind: "badge" },
  ]);
});

test("a printable keeps its kind when saved", async () => {
  const { event, asAdmin } = await setUpEvent();

  const templateId = await asAdmin.mutation(api.printables.createTemplate, {
    eventId: event._id,
    name: "Badges",
    ...defaultConfigForKind("badge"),
  });

  await expect(
    asAdmin.mutation(api.printables.saveTemplate, {
      templateId,
      ...defaultConfigForKind("placard"),
    }),
  ).rejects.toThrow("A printable cannot change its kind");
});

test("a duplicate shares sponsor logos that survive deleting the original", async () => {
  const { t, event, asAdmin } = await setUpEvent();

  const originalId = await asAdmin.mutation(api.printables.createTemplate, {
    eventId: event._id,
    name: "Badges",
    ...defaultConfigForKind("badge"),
  });

  const storageId = await t.run(async (ctx) => {
    const id = await ctx.storage.store(new Blob(["logo"], { type: "image/png" }));
    await ctx.db.patch("printableTemplates", originalId, {
      sponsorLogos: [{ storageId: id, order: 0 }],
    });

    return id;
  });

  const copyId = await asAdmin.mutation(api.printables.duplicateTemplate, {
    templateId: originalId,
    name: "Badges copy",
  });

  await asAdmin.mutation(api.printables.deleteTemplate, { templateId: originalId });

  const afterOriginalDeleted = await t.run(async (ctx) => ({
    copy: await ctx.db.get("printableTemplates", copyId),
    file: await ctx.storage.getUrl(storageId),
  }));

  expect(afterOriginalDeleted.copy?.name).toBe("Badges copy");
  expect(afterOriginalDeleted.copy?.sponsorLogos).toEqual([{ storageId, order: 0 }]);
  expect(afterOriginalDeleted.file).not.toBeNull();

  await asAdmin.mutation(api.printables.deleteTemplate, { templateId: copyId });

  expect(await t.run(async (ctx) => ctx.storage.getUrl(storageId))).toBeNull();
});

test("a printable name cannot be blank", async () => {
  const { event, asAdmin } = await setUpEvent();

  await expect(
    asAdmin.mutation(api.printables.createTemplate, {
      eventId: event._id,
      name: "   ",
      ...defaultConfigForKind("badge"),
    }),
  ).rejects.toThrow("Give the printable a name");
});

test("deleting a printable also deletes its unfinished sponsor logo uploads", async () => {
  const { t, event, asAdmin } = await setUpEvent();

  const templateId = await asAdmin.mutation(api.printables.createTemplate, {
    eventId: event._id,
    name: "Badges",
    ...defaultConfigForKind("badge"),
  });

  const pendingStorageId = await t.run(async (ctx) => {
    const id = await ctx.storage.store(new Blob(["logo"], { type: "image/png" }));
    await ctx.db.insert("printableSponsorLogoUploads", {
      orgId: event.orgId,
      eventId: event._id,
      templateId,
      pendingStorageId: id,
      pendingExpiresAt: Date.now() + 60_000,
      updatedAt: Date.now(),
    });

    return id;
  });

  await asAdmin.mutation(api.printables.deleteTemplate, { templateId });

  const remaining = await t.run(async (ctx) => ({
    file: await ctx.storage.getUrl(pendingStorageId),
    uploads: await ctx.db
      .query("printableSponsorLogoUploads")
      .withIndex("by_template", (q) => q.eq("templateId", templateId))
      .take(1),
  }));

  expect(remaining).toEqual({ file: null, uploads: [] });
});

async function insertField(
  t: Awaited<ReturnType<typeof setUpEvent>>["t"],
  eventId: Id<"events">,
  field: { key: string; type: "country" | "text"; archivedAt?: number },
) {
  await t.run((ctx) =>
    ctx.db.insert("participantFields", {
      eventId,
      label: field.key,
      required: false,
      filledBy: "admin",
      order: 0,
      answerCount: 0,
      updatedAt: Date.now(),
      ...field,
    }),
  );
}

function withCountryFlagBetweenLines(fieldKey: string) {
  const config = defaultConfigForKind("placard");
  const [nameLine] = config.lines;

  if (!nameLine) throw new Error("The placard default needs a name line");

  return {
    ...config,
    lines: [
      { ...nameLine, order: 0 },
      {
        kind: "countryFlag" as const,
        id: "flag",
        fieldKey,
        position: "middle" as const,
        horizontalAlignment: "right" as const,
        heightMm: 40.04,
        order: 1,
      },
      {
        ...nameLine,
        id: "country-name",
        template: "{{ country }}",
        order: 2,
      },
    ],
  };
}

test("a country flag is saved as a line in list order", async () => {
  const { t, event, asAdmin } = await setUpEvent();
  await insertField(t, event._id, { key: "country", type: "country" });

  const templateId = await asAdmin.mutation(api.printables.createTemplate, {
    eventId: event._id,
    name: "Placards",
    ...withCountryFlagBetweenLines("country"),
  });

  const template = await asAdmin.query(api.printables.getTemplate, { templateId });

  expect(template?.lines.map((line) => [line.kind, line.id, line.order])).toEqual([
    ["text", "name", 0],
    ["countryFlag", "flag", 1],
    ["text", "country-name", 2],
  ]);
  expect(template?.lines[1]).toMatchObject({ horizontalAlignment: "right", heightMm: 40 });
});

test.each([
  { label: "a text field", field: { key: "country", type: "text" as const } },
  {
    label: "an archived country field",
    field: { key: "country", type: "country" as const, archivedAt: 1 },
  },
  { label: "a missing field", field: null },
])("a country flag line cannot use $label", async ({ field }) => {
  const { t, event, asAdmin } = await setUpEvent();

  if (field) await insertField(t, event._id, field);

  await expect(
    asAdmin.mutation(api.printables.createTemplate, {
      eventId: event._id,
      name: "Placards",
      ...withCountryFlagBetweenLines("country"),
    }),
  ).rejects.toThrow("Choose an active Country Participant Field for each flag");
});

test("a country flag line needs a field", async () => {
  const { event, asAdmin } = await setUpEvent();

  await expect(
    asAdmin.mutation(api.printables.createTemplate, {
      eventId: event._id,
      name: "Placards",
      ...withCountryFlagBetweenLines(" "),
    }),
  ).rejects.toThrow("Choose a Country Participant Field for the flag.");
});

test("saving checks the whole printable config on the server", async () => {
  const { event, asAdmin } = await setUpEvent();

  await expect(
    asAdmin.mutation(api.printables.createTemplate, {
      eventId: event._id,
      name: "Badges",
      ...defaultConfigForKind("badge"),
      lineGapMm: 999,
    }),
  ).rejects.toThrow("Line gap must be");
});
