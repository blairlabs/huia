import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "@/convex/_generated/api";
import schema from "@/convex/schema";
import { POLICY_URL_MAX_CHARS } from "@/shared/limits";
import { insertAdmin, insertOrganization } from "@/convex/test/lecternFixtures";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

async function seedOrgWithAdmin(t: ReturnType<typeof convexTest>) {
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

test("an admin can save and clear an organisation social link", async () => {
  const t = convexTest(schema, modules);
  const { orgId, identity } = await seedOrgWithAdmin(t);

  await t.withIdentity(identity).mutation(api.organizations.updateBranding, {
    instagramUrl: " https://www.instagram.com/uoacys/ ",
  });

  const page = await t.query(api.organizations.getPublicPage);
  expect(page?.org.instagramUrl).toBe("https://www.instagram.com/uoacys/");

  await t.withIdentity(identity).mutation(api.organizations.updateBranding, {
    instagramUrl: null,
  });

  const cleared = await t.run((ctx) => ctx.db.get("organizations", orgId));
  expect(cleared?.instagramUrl).toBeUndefined();
});

test("updateBranding rejects a social link on another platform's domain", async () => {
  const t = convexTest(schema, modules);
  const { orgId, identity } = await seedOrgWithAdmin(t);

  await expect(
    t.withIdentity(identity).mutation(api.organizations.updateBranding, {
      xUrl: "https://instagram.com/uoacys",
    }),
  ).rejects.toThrow("X link must be on x.com or twitter.com");

  const org = await t.run((ctx) => ctx.db.get("organizations", orgId));
  expect(org?.xUrl).toBeUndefined();
});

test("updateBranding refuses a social link from someone who is not a member", async () => {
  const t = convexTest(schema, modules);
  const { orgId } = await seedOrgWithAdmin(t);

  await expect(
    t.withIdentity({ subject: "someone-else" }).mutation(api.organizations.updateBranding, {
      websiteUrl: "https://example.com",
    }),
  ).rejects.toThrow("You do not have access to this organisation");

  const org = await t.run((ctx) => ctx.db.get("organizations", orgId));
  expect(org?.websiteUrl).toBeUndefined();
});
