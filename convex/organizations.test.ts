import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { insertAdmin, insertOrganization } from "./test/lecternFixtures";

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
