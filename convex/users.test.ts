import { convexTest } from "@/convex/test/convexTest.testHelper";
import { z } from "zod";
import { afterEach, beforeEach, describe, expect, it, test, vi } from "vite-plus/test";
import { api, components, internal } from "@/convex/_generated/api";
import type { MutationCtx } from "@/convex/_generated/server";
import schema from "@/convex/schema";
import { registerBetterAuth } from "@/convex/test/betterAuth";
import type { TestConvexApp } from "@/convex/test/huiaFixtures";
import { itemAt } from "@/shared/item-at-test-helper";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

const authModules = import.meta.glob("./betterAuth/**/*.ts");

async function signIn(t: TestConvexApp, subject: string): Promise<void> {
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

test("outside local mode, nobody becomes an admin by signing in first", async () => {
  const t = convexTest(schema, modules);

  await signIn(t, "first-person");

  const state = await t.run(async (ctx) => ({
    organizations: await ctx.db.query("organizations").take(2),
    memberships: await ctx.db.query("memberships").take(1),
  }));

  expect(state.organizations).toHaveLength(1);
  expect(state.memberships).toHaveLength(0);
});

async function authUserIdForEmail(t: TestConvexApp, email: string): Promise<string> {
  return await t.run(async (ctx) => {
    const user: unknown = await ctx.runQuery(components.betterAuth.adapter.findOne, {
      model: "user",
      where: [{ field: "email", value: email }],
    });

    return z.object({ _id: z.string() }).parse(user)._id;
  });
}

test("setup creates an admin who can sign in, and nobody else becomes one", async () => {
  const t = convexTest(schema, modules);
  registerBetterAuth(t, authModules);

  await t.action(internal.setup.createAdmin, {
    email: " Ada@Example.com ",
    password: "correct-horse-battery",
    name: "Ada Lovelace",
  });

  const adminSubject = await authUserIdForEmail(t, "ada@example.com");
  await signIn(t, adminSubject);
  await signIn(t, "someone-else");

  await expect(
    t.withIdentity({ subject: adminSubject }).query(api.memberships.current, {}),
  ).resolves.toEqual({ kind: "member", role: "admin" });
  await expect(
    t.withIdentity({ subject: "someone-else" }).query(api.memberships.current, {}),
  ).resolves.toEqual({ kind: "none" });
});

test("running setup again for the same email resets the password and keeps one admin", async () => {
  const t = convexTest(schema, modules);
  registerBetterAuth(t, authModules);

  const admin = { email: "ada@example.com", name: "Ada", password: "first-password-1" };
  await t.action(internal.setup.createAdmin, admin);
  await t.action(internal.setup.createAdmin, { ...admin, password: "second-password-2" });

  const state = await t.run(async (ctx) => ({
    users: await ctx.db.query("users").take(2),
    memberships: await ctx.db.query("memberships").take(2),
  }));

  expect(state.users).toHaveLength(1);
  expect(state.memberships).toHaveLength(1);
});

async function signInWithPassword(t: TestConvexApp, email: string, password: string) {
  return await t.fetch("/api/auth/sign-in/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost:3000" },
    body: JSON.stringify({ email, password }),
  });
}

async function sessionFor(t: TestConvexApp, cookie: string) {
  const response = await t.fetch("/api/auth/get-session", {
    headers: { cookie, origin: "http://localhost:3000" },
  });

  return z
    .object({ user: z.object({ email: z.string() }) })
    .nullable()
    .parse(await response.json());
}

describe("resetting the admin password", () => {
  beforeEach(() => {
    vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
    vi.stubEnv("APP_URL", "http://localhost:3000");
    vi.stubEnv("BETTER_AUTH_SECRET", "test-secret-that-is-at-least-32-characters-long");
    vi.stubEnv("RESEND_API_KEY", "");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("signs out every existing session of that admin", async () => {
    const t = convexTest(schema, modules);
    registerBetterAuth(t, authModules);

    const admin = { email: "ada@example.com", name: "Ada", password: "first-password-1" };
    await t.action(internal.setup.createAdmin, admin);

    const signedIn = await signInWithPassword(t, admin.email, admin.password);
    expect(signedIn.status).toBe(200);

    const cookie = signedIn.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");

    expect(await sessionFor(t, cookie)).toMatchObject({ user: { email: admin.email } });

    await t.action(internal.setup.createAdmin, { ...admin, password: "second-password-2" });

    expect(await sessionFor(t, cookie)).toBeNull();
    expect((await signInWithPassword(t, admin.email, admin.password)).status).toBe(401);
    expect((await signInWithPassword(t, admin.email, "second-password-2")).status).toBe(200);
  });
});

test("setup refuses an email that someone holds through single sign-on without verifying it", async () => {
  const t = convexTest(schema, modules);
  registerBetterAuth(t, authModules);

  await t.run(async (ctx) => {
    const now = Date.now();
    await ctx.runMutation(components.betterAuth.adapter.create, {
      input: {
        model: "user",
        data: {
          email: "ada@example.com",
          name: "Squatter",
          emailVerified: false,
          createdAt: now,
          updatedAt: now,
        },
      },
    });
  });

  await expect(
    t.action(internal.setup.createAdmin, {
      email: "ada@example.com",
      name: "Ada",
      password: "correct-horse-battery",
    }),
  ).rejects.toThrow("without a verified email");

  const memberships = await t.run(async (ctx) => await ctx.db.query("memberships").take(1));

  expect(memberships).toHaveLength(0);
});

test("setup refuses a short password", async () => {
  const t = convexTest(schema, modules);
  registerBetterAuth(t, authModules);

  await expect(
    t.action(internal.setup.createAdmin, {
      email: "ada@example.com",
      name: "Ada",
      password: "short",
    }),
  ).rejects.toThrow("password of 12 to 128 characters");
});

describe("on a local deployment", () => {
  beforeEach(() => {
    vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("the first identity becomes an active admin", async () => {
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
      orgId: itemAt(state.organizations, 0)._id,
      userId: itemAt(state.users, 0)._id,
      status: "active",
    });
  });

  it("a later identity signing in gets no membership", async () => {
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

  it("nobody new is auto-granted while an active admin remains", async () => {
    const t = convexTest(schema, modules);
    registerBetterAuth(t, authModules);

    await signIn(t, "first-person");
    await signIn(t, "second-person");

    const { firstMembershipId, secondUserId, orgId } = await t.run(async (ctx) => {
      const organization = await requireOrganization(ctx);
      const first = await requireUser(ctx, "first-person");
      const second = await requireUser(ctx, "second-person");

      const membership = await ctx.db
        .query("memberships")
        .withIndex("by_org_and_user", (q) =>
          q.eq("orgId", organization._id).eq("userId", first._id),
        )
        .unique();

      if (!membership) throw new Error("The first person was not made an admin");

      return {
        firstMembershipId: membership._id,
        secondUserId: second._id,
        orgId: organization._id,
      };
    });

    await t
      .withIdentity({ subject: "first-person" })
      .mutation(api.memberships.grant, { userId: secondUserId, role: "admin" });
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
          .withIndex("by_org_and_status_and_role", (q) =>
            q.eq("orgId", orgId).eq("status", "active").eq("role", "admin"),
          )
          .take(2),
      };
    });

    expect(state.activeAdmins).toHaveLength(1);
    expect(state.thirdMemberships).toHaveLength(0);
  });
});
