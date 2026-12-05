import { convexTest } from "convex-test";
import { expect, test } from "vite-plus/test";
import { api, internal } from "@/convex/_generated/api";
import schema from "@/convex/schema";
import { POLICY_URL_MAX_CHARS } from "@/shared/limits";
import { FALLBACK_COUNTRY } from "@/shared/phone";
import { DEFAULT_TIME_ZONE, todayInTimeZone } from "@/shared/time-zone";
import { insertAdmin, insertEvent, insertOrganization } from "@/convex/test/huiaFixtures";
import type { TestConvexApp } from "@/convex/test/huiaFixtures";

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

async function insertLegacyPhoneCountryOrg(t: TestConvexApp) {
  return await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    await ctx.db.patch("organizations", org._id, { country: undefined, phoneCountry: "AU" });
    const { user } = await insertAdmin(ctx, org._id);

    return { orgId: org._id, identity: { subject: user.subject } };
  });
}

test("an organisation saved with only phoneCountry reads that as its country", async () => {
  const t = convexTest(schema, modules);
  const { identity } = await insertLegacyPhoneCountryOrg(t);

  expect((await t.query(api.organizations.getPublicPage, {}))?.org.country).toBe("AU");
  expect((await t.withIdentity(identity).query(api.mcp.callerContext, {})).org.country).toBe("AU");
});

test("saving the country removes the legacy phoneCountry", async () => {
  const t = convexTest(schema, modules);
  const { orgId, identity } = await insertLegacyPhoneCountryOrg(t);

  await t.withIdentity(identity).mutation(api.organizations.updateSettings, { country: "US" });

  const org = await t.run((ctx) => ctx.db.get("organizations", orgId));
  expect(org?.country).toBe("US");
  expect(org?.phoneCountry).toBeUndefined();

  const { page } = await t.withIdentity(identity).query(api.auditLog.listPage, {
    filters: { order: "asc" },
    paginationOpts: { numItems: 20, cursor: null },
  });

  expect(page[0]?.targets[0]?.changes).toEqual([{ field: "Country", before: "AU", after: "US" }]);
});

test("backfillCountry copies phoneCountry into country and is safe to run again", async () => {
  const t = convexTest(schema, modules);
  const { orgId } = await insertLegacyPhoneCountryOrg(t);

  expect(await t.mutation(internal.organizations.backfillCountry, {})).toBe(1);

  const org = await t.run((ctx) => ctx.db.get("organizations", orgId));
  expect(org?.country).toBe("AU");
  expect(org?.phoneCountry).toBeUndefined();
  expect(await t.mutation(internal.organizations.backfillCountry, {})).toBe(0);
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

test("an admin can save and clear the organisation refund policy link", async () => {
  const t = convexTest(schema, modules);
  const { orgId, identity } = await seedOrgWithAdmin(t);

  await t.withIdentity(identity).mutation(api.organizations.updateBranding, {
    refundPolicyUrl: " https://example.com/refunds ",
  });

  const saved = await t.run((ctx) => ctx.db.get("organizations", orgId));
  expect(saved?.refundPolicyUrl).toBe("https://example.com/refunds");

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

test("the public organisation page exposes the refund policy link", async () => {
  const t = convexTest(schema, modules);
  const { identity } = await seedOrgWithAdmin(t);

  await t.withIdentity(identity).mutation(api.organizations.updateBranding, {
    refundPolicyUrl: "https://example.com/refunds",
  });

  const page = await t.query(api.organizations.getPublicPage);

  expect(page?.org.refundPolicyUrl).toBe("https://example.com/refunds");
});

test("admins can add, edit and delete organisation links independently", async () => {
  const t = convexTest(schema, modules);
  const { identity } = await seedOrgWithAdmin(t);
  const admin = t.withIdentity(identity);

  const first = {
    id: "first",
    platform: "instagram",
    url: " https://www.instagram.com/first/ ",
  } as const;

  const second = {
    id: "second",
    platform: "instagram",
    url: "https://instagram.com/second",
  } as const;

  await admin.mutation(api.organizations.saveOrganizationLink, { link: first });
  await admin.mutation(api.organizations.saveOrganizationLink, { link: second });
  expect((await t.query(api.organizations.getPublicPage))?.org.links).toEqual([
    { ...first, url: first.url.trim() },
    second,
  ]);
  await admin.mutation(api.organizations.saveOrganizationLink, {
    link: { ...first, url: "https://instagram.com/updated" },
  });
  expect((await t.query(api.organizations.getPublicPage))?.org.links).toEqual([
    { ...first, url: "https://instagram.com/updated" },
    second,
  ]);

  await admin.mutation(api.organizations.removeOrganizationLink, { id: first.id });
  expect((await t.query(api.organizations.getPublicPage))?.org.links).toEqual([second]);
  await admin.mutation(api.organizations.removeOrganizationLink, { id: second.id });
  expect((await t.query(api.organizations.getPublicPage))?.org.links).toEqual([]);
});

test("public email is absent until an admin publishes it, and removing it clears it", async () => {
  const t = convexTest(schema, modules);
  const { identity } = await seedOrgWithAdmin(t);
  const admin = t.withIdentity(identity);
  const link = { id: "public-email", platform: "email", url: " Events+Club@EXAMPLE.ORG " } as const;
  const publicLinks = async () => (await t.query(api.organizations.getPublicPage))?.org.links;

  expect(await publicLinks()).toEqual([]);
  await expect(
    admin.mutation(api.organizations.saveOrganizationLink, {
      link: { ...link, url: "mailto:events@example.org?subject=Hi" },
    }),
  ).rejects.toThrow("Enter one email address");
  expect(await publicLinks()).toEqual([]);

  await admin.mutation(api.organizations.saveOrganizationLink, { link });
  expect(await publicLinks()).toEqual([{ ...link, url: "Events+Club@example.org" }]);

  await admin.mutation(api.organizations.removeOrganizationLink, { id: link.id });
  expect(await publicLinks()).toEqual([]);
});

test("admins reorder organisation links, and a stale order changes nothing", async () => {
  const t = convexTest(schema, modules);
  const { identity } = await seedOrgWithAdmin(t);
  const admin = t.withIdentity(identity);

  const links = (["first", "second", "third"] as const).map((id) => ({
    id,
    platform: "website" as const,
    url: `https://example.com/${id}`,
  }));

  for (const link of links) {
    await admin.mutation(api.organizations.saveOrganizationLink, { link });
  }

  const savedIds = async () =>
    (await t.query(api.organizations.getPublicPage))?.org.links.map((link) => link.id);

  await admin.mutation(api.organizations.reorderOrganizationLinks, {
    ids: ["third", "first", "second"],
  });
  expect(await savedIds()).toEqual(["third", "first", "second"]);

  for (const ids of [
    ["third", "first"],
    ["third", "first", "first"],
    ["third", "first", "gone"],
  ]) {
    await expect(
      admin.mutation(api.organizations.reorderOrganizationLinks, { ids }),
    ).rejects.toThrow("The organisation links changed while you were reordering. Try again.");
  }

  expect(await savedIds()).toEqual(["third", "first", "second"]);
  await expect(
    t
      .withIdentity({ subject: "someone-else" })
      .mutation(api.organizations.reorderOrganizationLinks, { ids: ["first", "second", "third"] }),
  ).rejects.toThrow("You do not have access to this organisation");
});

test("organisation links reject mismatched platforms without changing saved links", async () => {
  const t = convexTest(schema, modules);
  const { identity } = await seedOrgWithAdmin(t);
  await expect(
    t.withIdentity(identity).mutation(api.organizations.saveOrganizationLink, {
      link: { id: "bad", platform: "x", url: "https://instagram.com/example.collective" },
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
      link: { id: "bad", platform: "website", url: "https://example.com" },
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
