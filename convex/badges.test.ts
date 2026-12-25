/// <reference types="vite/client" />
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { expect, test } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
import schema from "@/convex/schema";
import {
  insertAdmin,
  insertEvent,
  insertOrganization,
} from "@/convex/test/huiaFixtures.testHelper";
import type { BadgeConfig } from "@/shared/badge-config";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

const template: BadgeConfig = {
  paperSize: "a4",
  badge: { widthMm: 86, heightMm: 54 },
  orgLogoHeightMm: 12,
  sponsorLogoHeightMm: 12,
  showLogo: true,
  showSponsorLogos: false,
  accentEnabled: true,
  accentColorSource: "custom",
  accentColorOverride: "#AABBCC",
  lineGapMm: 1.5,
  lines: [
    {
      id: "name",
      template: "{{ name }}",
      position: "middle",
      fontFamily: "Geist",
      fontSizePt: 20,
      fontWeight: 400,
      textColor: "#ABCDEF",
      order: 0,
    },
  ],
};

async function setUpEventWithAdmin() {
  const t = convexTest(schema, modules);

  const seeded = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);
    const event = await insertEvent(ctx, { orgId: organization._id });
    const { user } = await insertAdmin(ctx, organization._id);

    return { event, user };
  });

  return { event: seeded.event, asAdmin: t.withIdentity({ subject: seeded.user.subject }) };
}

test("saveTemplate stores lowercased colours", async () => {
  const { event, asAdmin } = await setUpEventWithAdmin();

  const saved = await asAdmin.mutation(api.badges.saveTemplate, {
    ...template,
    eventId: event._id,
  });

  expect(saved).toMatchObject({
    accentColorOverride: "#aabbcc",
    lines: [{ id: "name", textColor: "#abcdef" }],
  });
});

test("saveTemplate rejects an invalid line colour before writing a template", async () => {
  const { event, asAdmin } = await setUpEventWithAdmin();

  await expect(
    asAdmin.mutation(api.badges.saveTemplate, {
      ...template,
      lines: template.lines.map((line) => Object.assign({}, line, { textColor: "red" })),
      eventId: event._id,
    }),
  ).rejects.toThrow("Line text colour must be a #rrggbb hex value.");

  await expect(asAdmin.query(api.badges.getTemplate, { eventId: event._id })).resolves.toBeNull();
});
