/// <reference types="vite/client" />
import { ConvexError } from "convex/values";
import { expect, test } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  EDITED_MEANWHILE_DIALOG_MESSAGE,
  EDITED_MEANWHILE_PAGE_MESSAGE,
  refuseIfEditedMeanwhile,
} from "@/convex/lib/editedMeanwhile";
import { personIndexFields } from "@/convex/lib/tablePages";
import schema from "@/convex/schema";
import { convexTest } from "@/convex/test/convexTest.testHelper";
import {
  insertAdmin,
  insertEvent,
  insertOrganization,
} from "@/convex/test/huiaFixtures.testHelper";
import type { BadgeConfig } from "@/shared/badge-config";
import { itemAt } from "@/shared/item-at-test-helper";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

async function setUpAdmin() {
  const t = convexTest(schema, modules);

  const { eventId, subject } = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);
    const event = await insertEvent(ctx, { orgId: organization._id });
    const { user } = await insertAdmin(ctx, organization._id);

    return { eventId: event._id, subject: user.subject };
  });

  return { t, eventId, admin: t.withIdentity({ subject }) };
}

type Setup = Awaited<ReturnType<typeof setUpAdmin>>;

/**
 * Saves `mine` from a form that opened before someone else saved `theirs`, then from one opened after.
 *
 * @returns What the first save was refused with.
 */
async function staleSaveRefusal<T>(
  save: (values: { opened: T; next: T }) => Promise<void>,
  { first, theirs, mine }: { first: T; theirs: T; mine: T },
) {
  await save({ opened: first, next: theirs });

  let refusal: string | null = null;

  try {
    await save({ opened: first, next: mine });
  } catch (cause) {
    if (!(cause instanceof ConvexError)) throw cause;

    refusal = String(cause.data);
  }

  await save({ opened: theirs, next: mine });

  return refusal;
}

test("an edit is refused only if someone else changed what its form edits", () => {
  const opened = { name: "Ana", limit: 5 };
  const next = { name: "Anna", limit: undefined };

  const refused = expect.objectContaining({ data: EDITED_MEANWHILE_DIALOG_MESSAGE });

  const save =
    (stored: Parameters<typeof refuseIfEditedMeanwhile>[0], from?: typeof opened) => () =>
      refuseIfEditedMeanwhile(stored, from, next);

  expect(save({ name: "Ana", limit: 5, usedCount: 1 }, opened)).not.toThrow();
  expect(save({ name: "Ana", limit: 6 }, opened)).toThrow(refused);
  expect(save({ name: "Ana" }, opened)).toThrow(refused);
  expect(save({ name: "Anna", usedCount: 1 }, opened)).not.toThrow();
  expect(save({ name: "Ana", limit: 6 })).not.toThrow();
  expect(() => refuseIfEditedMeanwhile({ limit: 5 }, {}, { limit: 6 })).toThrow(ConvexError);
});

test("a stale waitlist entry edit is refused", async () => {
  const { t, eventId, admin }: Setup = await setUpAdmin();
  const first = { name: "Ana", email: "ana@example.com" };

  const entryId = await t.run(
    async (ctx) =>
      await ctx.db.insert("waitlistEntries", {
        eventId,
        ...first,
        ...personIndexFields(first.name, first.email),
        updatedAt: 0,
      }),
  );

  const refusal = await staleSaveRefusal(
    async ({ opened, next }) => {
      await admin.mutation(api.waitlist.update, { entryId, ...next, opened });
    },
    { first, theirs: { ...first, name: "Anna" }, mine: { ...first, name: "Annie" } },
  );

  expect(refusal).toBe(EDITED_MEANWHILE_DIALOG_MESSAGE);
});

test("a stale participant question edit is refused, including when only its options changed", async () => {
  const { t, eventId, admin } = await setUpAdmin();

  const fieldId = await admin.mutation(api.participantFields.create, {
    eventId,
    label: "Size",
    type: "select",
    required: false,
    options: [{ id: "s", label: "S" }],
  });

  const read = async () => {
    const field = await t.run(async (ctx) => await ctx.db.get("participantFields", fieldId));

    if (!field) throw new Error("Expected the Participant Field");

    const { label, type, required, filledBy, optionsRevision } = field;

    return { label, type, required, filledBy, optionsRevision };
  };

  const opened = await read();

  await admin.mutation(api.participantFields.update, {
    fieldId,
    options: [{ id: "s", label: "Small" }],
    optionsRevision: opened.optionsRevision,
    opened,
  });

  const rename = async (from: typeof opened) =>
    await admin.mutation(api.participantFields.update, { fieldId, label: "Shirt", opened: from });

  await expect(rename(opened)).rejects.toMatchObject({ data: EDITED_MEANWHILE_DIALOG_MESSAGE });
  await rename(await read());
  await expect(read()).resolves.toMatchObject({ label: "Shirt" });
});

test("a stale discount code edit is refused", async () => {
  const { eventId, admin } = await setUpAdmin();

  const first = {
    code: "EARLYBIRD",
    type: "percent" as const,
    value: 10,
    maxUses: 5,
    active: true,
  };

  await admin.mutation(api.discountCodes.create, { eventId, ...first });

  const { rows } = await admin.query(api.discountCodes.listForEvent, { eventId });
  const discountCodeId: Id<"discountCodes"> = itemAt(rows, 0)._id;

  const refusal = await staleSaveRefusal(
    async ({ opened, next }) => {
      await admin.mutation(api.discountCodes.update, { discountCodeId, ...next, opened });
    },
    { first, theirs: { ...first, maxUses: 6 }, mine: { ...first, value: 20 } },
  );

  expect(refusal).toBe(EDITED_MEANWHILE_DIALOG_MESSAGE);
});

test("a stale organisation link edit is refused", async () => {
  const { t, admin } = await setUpAdmin();
  const first = { platform: "website" as const, url: "https://example.com/first" };

  await admin.mutation(api.organizations.saveOrganizationLink, { link: first });
  const links = (await t.query(api.organizations.getPublicPage))?.org.links ?? [];
  const { id } = itemAt(links, 0);

  const refusal = await staleSaveRefusal(
    async ({ opened, next }) => {
      await admin.mutation(api.organizations.saveOrganizationLink, {
        link: { id, ...next },
        opened,
      });
    },
    {
      first,
      theirs: { ...first, url: "https://example.com/theirs" },
      mine: { ...first, url: "https://example.com/mine" },
    },
  );

  expect(refusal).toBe(EDITED_MEANWHILE_DIALOG_MESSAGE);
});

test("a stale notification edit is refused without repeating a key", async () => {
  const { admin } = await setUpAdmin();

  const first = {
    channel: "pushover" as const,
    appToken: "a".repeat(30),
    userKey: "u".repeat(30),
    enabledEvents: ["registration.created" as const],
  };

  const notificationId = await admin.mutation(api.notifications.manage.create, first);

  const refusal = await staleSaveRefusal(
    async ({ opened, next }) => {
      await admin.mutation(api.notifications.manage.update, { notificationId, ...next, opened });
    },
    {
      first,
      theirs: { ...first, appToken: "b".repeat(30) },
      mine: { ...first, userKey: "v".repeat(30) },
    },
  );

  expect(refusal).toBe(EDITED_MEANWHILE_PAGE_MESSAGE);
});

test("a stale badge template edit is refused, including the first one saved", async () => {
  const { eventId, admin } = await setUpAdmin();

  const first: BadgeConfig = {
    paperSize: "a4",
    badge: { widthMm: 86, heightMm: 54 },
    orgLogoHeightMm: 12,
    sponsorLogoHeightMm: 12,
    showLogo: true,
    showSponsorLogos: false,
    accentEnabled: false,
    accentColorSource: "organization",
    lineGapMm: 1.5,
    lines: [
      {
        id: "name",
        template: "{{ name }}",
        position: "middle",
        fontFamily: "Geist",
        fontSizePt: 20,
        fontWeight: 400,
        textColor: "#18181b",
        order: 0,
      },
    ],
  };

  const refusal = await staleSaveRefusal(
    async ({ opened, next }) => {
      await admin.mutation(api.badges.saveTemplate, { eventId, ...next, opened });
    },
    { first, theirs: { ...first, showLogo: !first.showLogo }, mine: { ...first, lineGapMm: 4 } },
  );

  expect(refusal).toBe(EDITED_MEANWHILE_PAGE_MESSAGE);
});
