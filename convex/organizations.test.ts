import { convexTest } from "@/convex/test/convexTest.testHelper";
import { expect, test } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
import schema from "@/convex/schema";
import { POLICY_URL_MAX_CHARS } from "@/shared/limits";
import { organizationLinkInputSchema } from "@/shared/organization-links";
import { FALLBACK_COUNTRY } from "@/shared/phone";
import { DEFAULT_TIME_ZONE, todayInTimeZone } from "@/shared/time-zone";
import {
  insertAdmin,
  insertEvent,
  insertOrganization,
} from "@/convex/test/huiaFixtures.testHelper";
import type { TestConvexApp } from "@/convex/test/huiaFixtures.testHelper";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

async function seedOrgWithAdmin(t: TestConvexApp) {
  return await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const { user } = await insertAdmin(ctx, org._id);

    return { orgId: org._id, identity: { subject: user.subject } };
  });
}

test("an admin can change the organisation time zone", async () => {
  const t = convexTest(schema, modules);
  const { orgId, identity } = await seedOrgWithAdmin(t);

  await t.withIdentity(identity).mutation(api.organizations.updateTimeZone, {
    timeZone: "Europe/London",
  });

  const org = await t.run((ctx) => ctx.db.get("organizations", orgId));
  expect(org?.timeZone).toBe("Europe/London");
});

test("an admin sets the organisation country, and the public page carries it", async () => {
  const t = convexTest(schema, modules);
  const { orgId, identity } = await seedOrgWithAdmin(t);

  expect((await t.query(api.organizations.getPublicPage, {}))?.org.country).toBe(FALLBACK_COUNTRY);

  await t.withIdentity(identity).mutation(api.organizations.updateCountry, { country: "AU" });

  const org = await t.run((ctx) => ctx.db.get("organizations", orgId));
  expect(org?.country).toBe("AU");
  expect((await t.query(api.organizations.getPublicPage, {}))?.org.country).toBe("AU");
  expect((await t.withIdentity(identity).query(api.organizations.get, {}))?.country).toBe("AU");
});

test("updateCountry refuses a country the number parser does not support", async () => {
  const t = convexTest(schema, modules);
  const { orgId, identity } = await seedOrgWithAdmin(t);

  await expect(
    t.withIdentity(identity).mutation(api.organizations.updateCountry, { country: "ZZ" }),
  ).rejects.toThrow("Choose a supported country");

  const org = await t.run((ctx) => ctx.db.get("organizations", orgId));
  expect(org?.country).toBe(FALLBACK_COUNTRY);
});

test("an organisation document without a country passes the schema and reads as NZ", async () => {
  const t = convexTest(schema, modules);

  await t.run((ctx) =>
    ctx.db.insert("organizations", {
      name: "Legacy Organisation",
      timeZone: DEFAULT_TIME_ZONE,
      links: [],
      updatedAt: Date.now(),
    }),
  );

  const org = await t.run((ctx) => ctx.db.query("organizations").first());
  expect(org?.country).toBeUndefined();
  expect((await t.query(api.organizations.getPublicPage, {}))?.org.country).toBe(FALLBACK_COUNTRY);
});

test("updateTimeZone rejects an unknown zone", async () => {
  const t = convexTest(schema, modules);
  const { identity } = await seedOrgWithAdmin(t);

  await expect(
    t.withIdentity(identity).mutation(api.organizations.updateTimeZone, {
      timeZone: "Not/AZone",
    }),
  ).rejects.toThrow("Choose a valid IANA time zone");
});

test("updateTimeZone refuses a caller who is not a member", async () => {
  const t = convexTest(schema, modules);
  const { orgId } = await seedOrgWithAdmin(t);

  await expect(
    t.withIdentity({ subject: "someone-else" }).mutation(api.organizations.updateTimeZone, {
      timeZone: "Europe/London",
    }),
  ).rejects.toThrow("You do not have access to this organisation");

  const org = await t.run((ctx) => ctx.db.get("organizations", orgId));
  expect(org?.timeZone).toBe("Pacific/Auckland");
});

test("an admin can save and clear the organisation refund policy link, and the public page shows it", async () => {
  const t = convexTest(schema, modules);
  const { orgId, identity } = await seedOrgWithAdmin(t);

  await t.withIdentity(identity).mutation(api.organizations.updateBranding, {
    refundPolicyUrl: " https://example.com/refunds ",
  });

  const saved = await t.run((ctx) => ctx.db.get("organizations", orgId));
  expect(saved?.refundPolicyUrl).toBe("https://example.com/refunds");
  expect((await t.query(api.organizations.getPublicPage))?.org.refundPolicyUrl).toBe(
    "https://example.com/refunds",
  );

  await t.withIdentity(identity).mutation(api.organizations.updateBranding, {
    refundPolicyUrl: null,
  });

  const cleared = await t.run((ctx) => ctx.db.get("organizations", orgId));
  expect(cleared?.refundPolicyUrl).toBeUndefined();
});

test("updateBranding rejects a refund policy link that is not https", async () => {
  const t = convexTest(schema, modules);
  const { identity } = await seedOrgWithAdmin(t);

  await expect(
    t.withIdentity(identity).mutation(api.organizations.updateBranding, {
      refundPolicyUrl: "http://example.com/refunds",
    }),
  ).rejects.toThrow("Refund policy link must start with https://");
});

test("updateBranding rejects a refund policy link too long for Stripe Checkout", async () => {
  const t = convexTest(schema, modules);
  const { identity } = await seedOrgWithAdmin(t);
  const refundPolicyUrl = `https://example.com/${"a".repeat(POLICY_URL_MAX_CHARS)}`;

  await expect(
    t.withIdentity(identity).mutation(api.organizations.updateBranding, { refundPolicyUrl }),
  ).rejects.toThrow(`Refund policy link must be ${POLICY_URL_MAX_CHARS} characters or fewer`);
});

test("admins can add, edit and delete organisation links independently", async () => {
  const t = convexTest(schema, modules);
  const { identity } = await seedOrgWithAdmin(t);
  const admin = t.withIdentity(identity);

  const first = organizationLinkInputSchema.parse({
    platform: "instagram",
    url: " https://www.instagram.com/first/ ",
  });

  const second = organizationLinkInputSchema.parse({
    platform: "instagram",
    url: "https://instagram.com/second",
  });

  await admin.mutation(api.organizations.saveOrganizationLink, { link: first });
  await admin.mutation(api.organizations.saveOrganizationLink, { link: second });

  const createdLinks = (await t.query(api.organizations.getPublicPage))?.org.links ?? [];
  expect(createdLinks).toHaveLength(2);
  const [savedFirst, savedSecond] = createdLinks;
  expect(savedFirst?.id).toBeTruthy();
  expect(savedSecond?.id).toBeTruthy();
  expect(savedFirst?.id).not.toBe(savedSecond?.id);
  expect(createdLinks).toEqual([
    { id: savedFirst?.id, platform: "instagram", url: "https://www.instagram.com/first/" },
    { id: savedSecond?.id, platform: "instagram", url: "https://instagram.com/second" },
  ]);

  if (!savedFirst || !savedSecond) throw new Error("Expected saved links");

  await admin.mutation(api.organizations.saveOrganizationLink, {
    link: organizationLinkInputSchema.parse({
      ...savedFirst,
      url: "https://instagram.com/updated",
    }),
  });
  expect((await t.query(api.organizations.getPublicPage))?.org.links).toEqual([
    { ...savedFirst, url: "https://instagram.com/updated" },
    savedSecond,
  ]);

  await admin.mutation(api.organizations.removeOrganizationLink, { id: savedFirst.id });
  expect((await t.query(api.organizations.getPublicPage))?.org.links).toEqual([savedSecond]);
  await admin.mutation(api.organizations.removeOrganizationLink, { id: savedSecond.id });
  expect((await t.query(api.organizations.getPublicPage))?.org.links).toEqual([]);
});

test("saveOrganizationLink rejects an unknown link id and names current ids", async () => {
  const t = convexTest(schema, modules);
  const { identity } = await seedOrgWithAdmin(t);
  const admin = t.withIdentity(identity);

  await expect(
    admin.mutation(api.organizations.saveOrganizationLink, {
      link: { id: "does-not-exist", platform: "website", url: "https://huia.app/" },
    }),
  ).rejects.toThrow('Unknown link id "does-not-exist"; this organisation has no links yet');

  await admin.mutation(api.organizations.saveOrganizationLink, {
    link: { platform: "website", url: "https://huia.app/" },
  });

  const saved = (await t.query(api.organizations.getPublicPage))?.org.links ?? [];
  const savedId = saved[0]?.id;
  expect(savedId).toBeTruthy();

  await expect(
    admin.mutation(api.organizations.saveOrganizationLink, {
      link: { id: "does-not-exist", platform: "website", url: "https://huia.app/other" },
    }),
  ).rejects.toThrow(`Unknown link id "does-not-exist"; current link ids: ${savedId}`);
});

test("updateSettings generates ids for new links, keeps known ids, rejects unknown or duplicate ids, and leaves links unchanged when omitted", async () => {
  const t = convexTest(schema, modules);
  const { identity } = await seedOrgWithAdmin(t);
  const admin = t.withIdentity(identity);

  const currentLinks = async () =>
    (await t.query(api.organizations.getPublicPage))?.org.links ?? [];

  await expect(
    admin.mutation(api.organizations.updateSettings, {
      links: [{ id: "does-not-exist", platform: "website", url: "https://huia.app/" }],
    }),
  ).rejects.toThrow('Unknown link id "does-not-exist"; this organisation has no links yet');
  expect(await currentLinks()).toEqual([]);

  await admin.mutation(api.organizations.updateSettings, {
    links: [
      { platform: "website", url: "https://huia.app" },
      { platform: "email", url: "hello@huia.app" },
    ],
  });

  const created = await currentLinks();
  expect(created).toHaveLength(2);
  const [webLink, emailLink] = created;

  if (!webLink || !emailLink) throw new Error("Expected created links");

  expect(webLink.id).toBeTruthy();
  expect(emailLink.id).toBeTruthy();
  expect(webLink.id).not.toBe(emailLink.id);

  await admin.mutation(api.organizations.updateSettings, {
    links: [
      { id: emailLink.id, platform: "email", url: "team@huia.app" },
      { platform: "instagram", url: "https://instagram.com/huia" },
    ],
  });

  const updated = await currentLinks();
  expect(updated).toHaveLength(2);
  expect(updated[0]).toEqual({ id: emailLink.id, platform: "email", url: "team@huia.app" });
  const instagramLink = updated[1];

  if (!instagramLink) throw new Error("Expected new link");

  expect(instagramLink.id).toBeTruthy();
  expect(instagramLink.id).not.toBe(emailLink.id);
  expect(instagramLink.id).not.toBe(webLink.id);

  await admin.mutation(api.organizations.updateSettings, { name: "Renamed Org" });
  expect(await currentLinks()).toEqual(updated);

  await expect(
    admin.mutation(api.organizations.updateSettings, {
      name: "Should Not Save",
      links: [{ id: "does-not-exist", platform: "website", url: "https://huia.app/" }],
    }),
  ).rejects.toThrow(
    `Unknown link id "does-not-exist"; current link ids: ${emailLink.id}, ${instagramLink.id}`,
  );

  await expect(
    admin.mutation(api.organizations.updateSettings, {
      name: "Should Not Save Duplicate",
      links: [
        { id: emailLink.id, platform: "email", url: "team@huia.app" },
        { id: emailLink.id, platform: "website", url: "https://huia.app/" },
      ],
    }),
  ).rejects.toThrow("Organisation links must have unique ids");

  const page = await t.query(api.organizations.getPublicPage);
  expect(page?.org.name).toBe("Renamed Org");
  expect(page?.org.links).toEqual(updated);
});

test("public email is absent until an admin publishes it, and removing it clears it", async () => {
  const t = convexTest(schema, modules);
  const { identity } = await seedOrgWithAdmin(t);
  const admin = t.withIdentity(identity);
  const link = { platform: "email", url: " Events+Club@EXAMPLE.ORG " } as const;
  const publicLinks = async () => (await t.query(api.organizations.getPublicPage))?.org.links;

  expect(await publicLinks()).toEqual([]);
  await expect(
    admin.mutation(api.organizations.saveOrganizationLink, {
      link: { ...link, url: "mailto:events@example.org?subject=Hi" },
    }),
  ).rejects.toThrow("Enter one email address");
  expect(await publicLinks()).toEqual([]);

  await admin.mutation(api.organizations.saveOrganizationLink, { link });
  const savedLinks = (await publicLinks()) ?? [];
  expect(savedLinks).toHaveLength(1);
  const savedEmail = savedLinks[0];

  if (!savedEmail) throw new Error("Expected saved email link");

  expect(savedEmail).toEqual({
    id: savedEmail.id,
    platform: "email",
    url: "Events+Club@example.org",
  });

  await admin.mutation(api.organizations.removeOrganizationLink, { id: savedEmail.id });
  expect(await publicLinks()).toEqual([]);
});

test("admins reorder organisation links, and a stale order changes nothing", async () => {
  const t = convexTest(schema, modules);
  const { identity } = await seedOrgWithAdmin(t);
  const admin = t.withIdentity(identity);

  const links = (["first", "second", "third"] as const).map((slug) => ({
    platform: "website" as const,
    url: `https://example.com/${slug}`,
  }));

  for (const link of links) {
    await admin.mutation(api.organizations.saveOrganizationLink, { link });
  }

  const savedIds = async () =>
    (await t.query(api.organizations.getPublicPage))?.org.links.map((link) => link.id);

  const [first, second, third] = (await savedIds()) ?? [];

  if (!first || !second || !third) throw new Error("Expected three saved links");

  await admin.mutation(api.organizations.reorderOrganizationLinks, {
    ids: [third, first, second],
  });
  expect(await savedIds()).toEqual([third, first, second]);

  for (const [ids, problems] of [
    [[third, first], `missing [${second}]`],
    [[third, first, first], `missing [${second}]; repeated [${first}]`],
    [[third, first, "gone"], `missing [${second}]; unexpected [gone]`],
  ] as const) {
    await expect(
      admin.mutation(api.organizations.reorderOrganizationLinks, { ids: [...ids] }),
    ).rejects.toThrow(`ids must list every organisation link once: ${problems}`);
  }

  expect(await savedIds()).toEqual([third, first, second]);
  await expect(
    t
      .withIdentity({ subject: "someone-else" })
      .mutation(api.organizations.reorderOrganizationLinks, { ids: [first, second, third] }),
  ).rejects.toThrow("You do not have access to this organisation");
});

test("organisation links reject mismatched platforms without changing saved links", async () => {
  const t = convexTest(schema, modules);
  const { identity } = await seedOrgWithAdmin(t);
  await expect(
    t.withIdentity(identity).mutation(api.organizations.saveOrganizationLink, {
      link: { platform: "x", url: "https://instagram.com/example.collective" },
    }),
  ).rejects.toThrow("X link must be on x.com or twitter.com");
  expect((await t.query(api.organizations.getPublicPage))?.org.links).toEqual([]);
});

test("organisation links refuse writes from someone without access", async () => {
  const t = convexTest(schema, modules);
  await seedOrgWithAdmin(t);
  const outsider = t.withIdentity({ subject: "someone-else" });
  await expect(
    outsider.mutation(api.organizations.saveOrganizationLink, {
      link: { platform: "website", url: "https://example.com" },
    }),
  ).rejects.toThrow("You do not have access to this organisation");
  await expect(
    outsider.mutation(api.organizations.removeOrganizationLink, { id: "bad" }),
  ).rejects.toThrow("You do not have access to this organisation");
});

test("the sitemap lists every non-draft Event and no drafts", async () => {
  const t = convexTest(schema, modules);

  await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);

    for (const status of ["draft", "waitlist", "open", "closed"] as const) {
      await insertEvent(ctx, { orgId: org._id, slug: status, status });
    }
  });

  const sitemap = await t.query(api.organizations.getSitemap);

  expect(sitemap?.events.map((event) => event.slug).toSorted()).toEqual([
    "closed",
    "open",
    "waitlist",
  ]);
});

test("the Event feed lists upcoming non-draft Events by publish time, falling back to creation", async () => {
  const t = convexTest(schema, modules);
  const now = Date.UTC(2026, 11, 2, 12);
  const today = todayInTimeZone(DEFAULT_TIME_ZONE, now);

  const fixtures = [
    { slug: "draft", status: "draft", lastDaySort: today, publishedAt: undefined },
    { slug: "past", status: "open", lastDaySort: today - 86_400_000, publishedAt: now - 2000 },
    { slug: "published", status: "waitlist", lastDaySort: today, publishedAt: now - 1000 },
    { slug: "legacy", status: "closed", lastDaySort: today, publishedAt: undefined },
  ] as const;

  const legacyCreatedAt = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    let createdAt = 0;

    for (const { slug, status, lastDaySort, publishedAt } of fixtures) {
      const event = await insertEvent(ctx, { orgId: org._id, slug, status });

      await ctx.db.patch("events", event._id, { lastDaySort, publishedAt });

      if (slug === "legacy") createdAt = event._creationTime;
    }

    return createdAt;
  });

  const feed = await t.query(api.organizations.getEventFeed, { now });

  expect(
    feed?.events.map(({ slug, status, publishedAt }) => ({ slug, status, publishedAt })),
  ).toEqual([
    { slug: "published", status: "waitlist", publishedAt: now - 1000 },
    { slug: "legacy", status: "closed", publishedAt: legacyCreatedAt },
  ]);
});

const december2026 = (date: number) => Date.UTC(2026, 11, date);
const aucklandMidnight = Date.UTC(2026, 11, 26, 11);
const utcMidnight = december2026(27);

async function seedDecemberEvents(timeZone: string) {
  const t = convexTest(schema, modules);

  await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    await ctx.db.patch("organizations", org._id, { timeZone });

    for (const date of [25, 26, 27]) {
      const event = await insertEvent(ctx, { orgId: org._id, slug: `dec-${date}` });
      await ctx.db.patch("events", event._id, { lastDaySort: december2026(date) });
    }
  });

  return async (day: { now?: number; today?: number }) => {
    const page = await t.query(api.organizations.listPublicEvents, {
      paginationOpts: { numItems: 10, cursor: null },
      ...day,
    });

    return page.page.map((event) => event.slug);
  };
}

test("public Events start from the organisation's calendar day at `now`, either side of local midnight", async () => {
  const cases = [
    { timeZone: "Pacific/Auckland", now: aucklandMidnight - 1, slugs: ["dec-26", "dec-27"] },
    { timeZone: "Pacific/Auckland", now: aucklandMidnight, slugs: ["dec-27"] },
    { timeZone: "Pacific/Auckland", now: utcMidnight - 1, slugs: ["dec-27"] },
    { timeZone: "UTC", now: aucklandMidnight, slugs: ["dec-26", "dec-27"] },
    { timeZone: "UTC", now: utcMidnight - 1, slugs: ["dec-26", "dec-27"] },
    { timeZone: "UTC", now: utcMidnight, slugs: ["dec-27"] },
  ];

  for (const { timeZone, now, slugs } of cases) {
    const listSlugs = await seedDecemberEvents(timeZone);

    expect({ timeZone, now, slugs: await listSlugs({ now }) }).toEqual({ timeZone, now, slugs });
  }
});

test("public Events still honour `today` from tabs loaded before `now` replaced it", async () => {
  for (const timeZone of ["Pacific/Auckland", "UTC"]) {
    const listSlugs = await seedDecemberEvents(timeZone);

    expect(await listSlugs({ today: december2026(26) })).toEqual(["dec-26", "dec-27"]);
    expect(await listSlugs({ today: december2026(27) })).toEqual(["dec-27"]);
  }
});

test("public Events prefer `now` over `today` and refuse a request with neither", async () => {
  const listSlugs = await seedDecemberEvents("Pacific/Auckland");

  expect(await listSlugs({ now: aucklandMidnight, today: december2026(25) })).toEqual(["dec-27"]);
  await expect(listSlugs({})).rejects.toThrow("Pass `now` to list public events");
});
