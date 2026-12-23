/// <reference types="vite/client" />
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { expect, test } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import schema from "@/convex/schema";
import { registerBetterAuth } from "@/convex/test/betterAuth";
import { insertAdmin, insertHelper, insertOrganization } from "@/convex/test/huiaFixtures";
import {
  deriveMembershipState,
  grantMembership,
  LastActiveAdminError,
  revokeMembership,
  transitionMembership,
} from "@/convex/lib/memberships";
import type { MembershipState } from "@/convex/lib/memberships";
import { Result } from "effect";
import type { MembershipRole } from "@/shared/permissions";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);
const authModules = import.meta.glob("./betterAuth/**/*.ts");

function membershipRecord(status: MembershipState, role: MembershipRole) {
  return { status, role };
}

async function setUpMemberships() {
  const t = convexTest(schema, modules);

  registerBetterAuth(t, authModules);

  const seeded = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const { user: admin, membership } = await insertAdmin(ctx, org._id);

    const memberId = await ctx.db.insert("users", {
      subject: "invited-user",
      email: "invited@example.com",
      nameCustomized: false,
      avatarCustomized: false,
      updatedAt: Date.now(),
    });

    return { org, admin, membership, memberId };
  });

  return { t, ...seeded, asAdmin: t.withIdentity({ subject: seeded.admin.subject }) };
}

async function membershipFor(
  t: Awaited<ReturnType<typeof setUpMemberships>>["t"],
  orgId: Id<"organizations">,
  userId: Id<"users">,
) {
  return await t.run(
    async (ctx) =>
      await ctx.db
        .query("memberships")
        .withIndex("by_org_and_user", (q) => q.eq("orgId", orgId).eq("userId", userId))
        .unique(),
  );
}

test("membership states derive from the record", () => {
  expect(deriveMembershipState(null)).toEqual({ kind: "none" });
  expect(deriveMembershipState(membershipRecord("active", "admin"))).toEqual({
    kind: "active",
    role: "admin",
  });
  expect(deriveMembershipState(membershipRecord("inactive", "helper"))).toEqual({
    kind: "inactive",
    role: "helper",
  });
});

test("grant activates, switches roles, or ignores matching active memberships", () => {
  expect(
    transitionMembership({ kind: "none" }, { type: "grant-requested", role: "helper" }),
  ).toEqual({
    kind: "granted",
    role: "helper",
    from: { kind: "none" },
  });
  expect(
    transitionMembership(
      { kind: "inactive", role: "helper" },
      { type: "grant-requested", role: "admin" },
    ),
  ).toEqual({
    kind: "granted",
    role: "admin",
    from: { kind: "inactive", role: "helper" },
  });
  expect(
    transitionMembership(
      { kind: "active", role: "helper" },
      { type: "grant-requested", role: "admin" },
    ),
  ).toEqual({
    kind: "role-changed",
    fromRole: "helper",
    toRole: "admin",
  });
  expect(
    transitionMembership(
      { kind: "active", role: "admin" },
      { type: "grant-requested", role: "admin" },
    ),
  ).toEqual({
    kind: "already-has-role",
    role: "admin",
  });
});

test("revoke deactivates an active membership and leaves any other alone", () => {
  expect(
    transitionMembership({ kind: "active", role: "helper" }, { type: "revoke-requested" }),
  ).toEqual({
    kind: "revoked",
    role: "helper",
  });
  expect(
    transitionMembership({ kind: "inactive", role: "admin" }, { type: "revoke-requested" }),
  ).toEqual({
    kind: "already-inactive",
  });
  expect(transitionMembership({ kind: "none" }, { type: "revoke-requested" })).toEqual({
    kind: "already-inactive",
  });
});

test("grant makes a person an admin or a helper", async () => {
  const { t, org, memberId, asAdmin } = await setUpMemberships();

  await asAdmin.mutation(api.memberships.grant, { userId: memberId, role: "helper" });

  expect(await membershipFor(t, org._id, memberId)).toMatchObject({
    status: "active",
    role: "helper",
  });
  expect(
    await t.withIdentity({ subject: "invited-user" }).query(api.memberships.current, {}),
  ).toEqual({ kind: "member", role: "helper" });

  await asAdmin.mutation(api.memberships.grant, { userId: memberId, role: "admin" });

  expect(await membershipFor(t, org._id, memberId)).toMatchObject({
    status: "active",
    role: "admin",
  });
});

test("granting the same active role again leaves one active membership", async () => {
  const { t, org, memberId, asAdmin } = await setUpMemberships();

  await asAdmin.mutation(api.memberships.grant, { userId: memberId, role: "admin" });
  await asAdmin.mutation(api.memberships.grant, { userId: memberId, role: "admin" });

  const memberships = await t.run(
    async (ctx) =>
      await ctx.db
        .query("memberships")
        .withIndex("by_org_and_user", (q) => q.eq("orgId", org._id).eq("userId", memberId))
        .take(2),
  );

  expect(memberships).toHaveLength(1);
  expect(memberships[0]).toMatchObject({ status: "active", role: "admin" });
});

test("revoke deactivates a membership", async () => {
  const { t, org, memberId, asAdmin } = await setUpMemberships();

  await asAdmin.mutation(api.memberships.grant, { userId: memberId, role: "admin" });
  const granted = await membershipFor(t, org._id, memberId);

  if (!granted) throw new Error("Expected a granted membership");

  await asAdmin.mutation(api.memberships.revoke, { membershipId: granted._id });

  expect(await membershipFor(t, org._id, memberId)).toMatchObject({ status: "inactive" });
});

test("re-granting a revoked membership reactivates the same row with the new role", async () => {
  const { t, org, memberId, asAdmin } = await setUpMemberships();

  await asAdmin.mutation(api.memberships.grant, { userId: memberId, role: "admin" });
  const granted = await membershipFor(t, org._id, memberId);

  if (!granted) throw new Error("Expected a granted membership");

  await asAdmin.mutation(api.memberships.revoke, { membershipId: granted._id });
  await asAdmin.mutation(api.memberships.grant, { userId: memberId, role: "helper" });

  const regranted = await membershipFor(t, org._id, memberId);

  expect(regranted?._id).toBe(granted._id);
  expect(regranted).toMatchObject({ status: "active", role: "helper" });
});

test("the last admin cannot be revoked or demoted even when a helper is active", async () => {
  const { t, org, admin, membership, asAdmin } = await setUpMemberships();
  const helper = await t.run(async (ctx) => await insertHelper(ctx, org._id));

  await expect(
    asAdmin.mutation(api.memberships.revoke, { membershipId: membership._id }),
  ).rejects.toThrow("The last admin cannot be revoked. Make another person an admin first.");

  await expect(
    asAdmin.mutation(api.memberships.grant, { userId: admin._id, role: "helper" }),
  ).rejects.toThrow("The last admin cannot be demoted. Make another person an admin first.");

  await expect(
    asAdmin.mutation(api.memberships.revoke, { membershipId: helper.membership._id }),
  ).resolves.toBeNull();
});

function lastActiveAdminFailure(result: Result.Result<unknown, LastActiveAdminError>) {
  return Result.match(result, {
    onSuccess: () => null,
    onFailure: (error) =>
      error instanceof LastActiveAdminError
        ? {
            operation: error.operation,
            reason: error.reason,
            orgId: error.orgId,
            userId: error.userId,
            message: error.message,
          }
        : null,
  });
}

test("demoting or revoking the last admin returns LastActiveAdminError without writing", async () => {
  const { t, org, admin, membership } = await setUpMemberships();

  const outcomes = await t.run(async (ctx) => ({
    demoted: lastActiveAdminFailure(await grantMembership(ctx, org._id, admin._id, "helper")),
    revoked: lastActiveAdminFailure(await revokeMembership(ctx, membership)),
  }));

  expect(outcomes).toEqual({
    demoted: {
      operation: "grantMembership",
      reason: "WouldDemoteLastAdmin",
      orgId: org._id,
      userId: admin._id,
      message:
        "The Membership was not changed because it would demote the last active Admin. Make another person an Admin first.",
    },
    revoked: {
      operation: "revokeMembership",
      reason: "WouldRevokeLastAdmin",
      orgId: org._id,
      userId: admin._id,
      message:
        "The Membership was not revoked because it is the last active Admin. Make another person an Admin first.",
    },
  });

  expect(await membershipFor(t, org._id, admin._id)).toMatchObject({
    status: "active",
    role: "admin",
  });
});

test("revoking an inactive membership is a no-op", async () => {
  const { t, org, memberId, asAdmin } = await setUpMemberships();

  await asAdmin.mutation(api.memberships.grant, { userId: memberId, role: "admin" });
  const granted = await membershipFor(t, org._id, memberId);

  if (!granted) throw new Error("Expected a granted membership");

  await asAdmin.mutation(api.memberships.revoke, { membershipId: granted._id });
  await asAdmin.mutation(api.memberships.revoke, { membershipId: granted._id });

  expect(await membershipFor(t, org._id, memberId)).toMatchObject({ status: "inactive" });
});

test("people export pages cover every person once with their access status", async () => {
  const { admin, memberId, asAdmin } = await setUpMemberships();

  const first = await asAdmin.query(api.memberships.exportPage, {
    paginationOpts: { numItems: 1, cursor: null },
  });

  const second = await asAdmin.query(api.memberships.exportPage, {
    paginationOpts: { numItems: 1, cursor: first.continueCursor },
  });

  expect(first.isDone).toBe(false);
  expect([...first.page, ...second.page].map(({ user }) => user._id).toSorted()).toEqual(
    [admin._id, memberId].toSorted(),
  );
  expect(
    [...first.page, ...second.page].find(({ user }) => user._id === admin._id)?.membership,
  ).toMatchObject({ status: "active", role: "admin" });
  expect(
    [...first.page, ...second.page].find(({ user }) => user._id === memberId)?.membership,
  ).toBeNull();
});

test("people export requires access:manage permission and bounds each page", async () => {
  const { t, org, asAdmin } = await setUpMemberships();
  const helper = await t.run(async (ctx) => await insertHelper(ctx, org._id));
  const paginationOpts = { numItems: 50, cursor: null };

  await expect(t.query(api.memberships.exportPage, { paginationOpts })).rejects.toThrow(
    /authenticated|signed in|admin|access/i,
  );
  await expect(
    t
      .withIdentity({ subject: "invited-user" })
      .query(api.memberships.exportPage, { paginationOpts }),
  ).rejects.toThrow(/authenticated|signed in|admin|access/i);
  await expect(
    t
      .withIdentity({ subject: helper.user.subject })
      .query(api.memberships.exportPage, { paginationOpts }),
  ).rejects.toThrow("You do not have permission to perform this action");
  await expect(
    asAdmin.query(api.memberships.exportPage, {
      paginationOpts: { numItems: 501, cursor: null },
    }),
  ).rejects.toThrow("Cannot export more than 500 people at once");
});

test("people export rejects cursor ranges that bypass the page size", async () => {
  const { asAdmin } = await setUpMemberships();
  const paginationOpts = { numItems: 1, cursor: null, endCursor: "range" };

  await expect(asAdmin.query(api.memberships.exportPage, { paginationOpts })).rejects.toThrow(
    /endCursor|extra field/i,
  );
});
