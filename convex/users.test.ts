import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import type { MutationCtx } from "./_generated/server";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

type TestConvex = ReturnType<typeof convexTest>;

async function signIn(t: TestConvex, subject: string): Promise<void> {
  await t.withIdentity({ subject }).mutation(api.users.ensureCurrent, {});
}

async function userBySubject(ctx: MutationCtx, subject: string) {
  return await ctx.db
    .query("users")
    .withIndex("by_subject", (q) => q.eq("subject", subject))
    .unique();
}

async function requireUser(ctx: MutationCtx, subject: string) {
  const user = await userBySubject(ctx, subject);

  if (!user) throw new Error(`No user signed in as ${subject}`);

  return user;
}

async function requireOrganization(ctx: MutationCtx) {
  const organization = await ctx.db.query("organizations").first();

  if (!organization) throw new Error("No organisation was created");

  return organization;
}

test("on an empty deployment the first identity becomes an active admin", async () => {
  const t = convexTest(schema, modules);

  await signIn(t, "first-person");

  const state = await t.run(async (ctx) => ({
    users: await ctx.db.query("users").take(2),
    organizations: await ctx.db.query("organizations").take(2),
    memberships: await ctx.db.query("memberships").take(2),
  }));

  expect(state.organizations).toHaveLength(1);
  expect(state.users).toHaveLength(1);
  expect(state.memberships).toHaveLength(1);
  expect(state.memberships[0]).toMatchObject({
    orgId: state.organizations[0]._id,
    userId: state.users[0]._id,
    role: "admin",
    status: "active",
  });
});

test("a later identity signing in gets no membership", async () => {
  const t = convexTest(schema, modules);

  await signIn(t, "first-person");
  await signIn(t, "second-person");

  const memberships = await t.run(async (ctx) => {
    const second = await requireUser(ctx, "second-person");

    return await ctx.db
      .query("memberships")
      .withIndex("by_user", (q) => q.eq("userId", second._id))
      .take(1);
  });

  expect(memberships).toHaveLength(0);
});

test("nobody new is auto-granted while an active admin remains", async () => {
  const t = convexTest(schema, modules);

  await signIn(t, "first-person");
  await signIn(t, "second-person");

  const { firstMembershipId, secondUserId, orgId } = await t.run(async (ctx) => {
    const organization = await requireOrganization(ctx);
    const first = await requireUser(ctx, "first-person");
    const second = await requireUser(ctx, "second-person");

    const membership = await ctx.db
      .query("memberships")
      .withIndex("by_org_and_user", (q) => q.eq("orgId", organization._id).eq("userId", first._id))
      .unique();

    if (!membership) throw new Error("The first person was not made an admin");

    return { firstMembershipId: membership._id, secondUserId: second._id, orgId: organization._id };
  });

  await t
    .withIdentity({ subject: "first-person" })
    .mutation(api.memberships.grant, { userId: secondUserId });
  await t
    .withIdentity({ subject: "second-person" })
    .mutation(api.memberships.revoke, { membershipId: firstMembershipId });

  await signIn(t, "third-person");

  const state = await t.run(async (ctx) => {
    const third = await requireUser(ctx, "third-person");

    return {
      thirdMemberships: await ctx.db
        .query("memberships")
        .withIndex("by_user", (q) => q.eq("userId", third._id))
        .take(1),
      activeAdmins: await ctx.db
        .query("memberships")
        .withIndex("by_org_and_status", (q) => q.eq("orgId", orgId).eq("status", "active"))
        .take(2),
    };
  });

  expect(state.activeAdmins).toHaveLength(1);
  expect(state.thirdMemberships).toHaveLength(0);
});

test("first sign-in records no first-admin marker on the organisation", async () => {
  const t = convexTest(schema, modules);

  await signIn(t, "first-person");

  const organization = await t.run((ctx) => requireOrganization(ctx));

  expect(organization).not.toHaveProperty("firstAdminGrantedAt");
});
