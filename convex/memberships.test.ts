/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import schema from "@/convex/schema";
import { insertAdmin, insertOrganization } from "@/convex/test/lecternFixtures";
import {
  deriveMembershipState,
  transitionMembership,
  type MembershipState,
} from "@/convex/lib/memberships";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

function membershipWithStatus(status: MembershipState) {
  return { status };
}

async function setUpMemberships() {
  const t = convexTest(schema, modules);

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
  expect(deriveMembershipState(null)).toBe("none");
  expect(deriveMembershipState(membershipWithStatus("active"))).toBe("active");
  expect(deriveMembershipState(membershipWithStatus("inactive"))).toBe("inactive");
});

test("grant activates a missing or inactive membership and ignores an active one", () => {
  expect(transitionMembership("none", { type: "grant-requested" })).toEqual({
    kind: "granted",
    from: "none",
  });
  expect(transitionMembership("inactive", { type: "grant-requested" })).toEqual({
    kind: "granted",
    from: "inactive",
  });
  expect(transitionMembership("active", { type: "grant-requested" })).toEqual({
    kind: "already-active",
  });
});

test("revoke deactivates an active membership and leaves any other alone", () => {
  expect(transitionMembership("active", { type: "revoke-requested" })).toEqual({ kind: "revoked" });
  expect(transitionMembership("inactive", { type: "revoke-requested" })).toEqual({
    kind: "already-inactive",
  });
  expect(transitionMembership("none", { type: "revoke-requested" })).toEqual({
    kind: "already-inactive",
  });
});

test("grant makes a person an admin", async () => {
  const { t, org, memberId, asAdmin } = await setUpMemberships();

  await asAdmin.mutation(api.memberships.grant, { userId: memberId });

  expect(await membershipFor(t, org._id, memberId)).toMatchObject({ status: "active" });
});

test("granting an active admin again leaves one active membership", async () => {
  const { t, org, memberId, asAdmin } = await setUpMemberships();

  await asAdmin.mutation(api.memberships.grant, { userId: memberId });
  await asAdmin.mutation(api.memberships.grant, { userId: memberId });

  const memberships = await t.run(
    async (ctx) =>
      await ctx.db
        .query("memberships")
        .withIndex("by_org_and_user", (q) => q.eq("orgId", org._id).eq("userId", memberId))
        .take(2),
  );

  expect(memberships).toHaveLength(1);
  expect(memberships[0].status).toBe("active");
});

test("revoke deactivates a membership", async () => {
  const { t, org, memberId, asAdmin } = await setUpMemberships();

  await asAdmin.mutation(api.memberships.grant, { userId: memberId });
  const granted = await membershipFor(t, org._id, memberId);

  if (!granted) throw new Error("Expected a granted membership");

  await asAdmin.mutation(api.memberships.revoke, { membershipId: granted._id });

  expect(await membershipFor(t, org._id, memberId)).toMatchObject({ status: "inactive" });
});

test("re-granting a revoked membership reactivates the same row", async () => {
  const { t, org, memberId, asAdmin } = await setUpMemberships();

  await asAdmin.mutation(api.memberships.grant, { userId: memberId });
  const granted = await membershipFor(t, org._id, memberId);

  if (!granted) throw new Error("Expected a granted membership");

  await asAdmin.mutation(api.memberships.revoke, { membershipId: granted._id });
  await asAdmin.mutation(api.memberships.grant, { userId: memberId });

  const regranted = await membershipFor(t, org._id, memberId);

  expect(regranted?._id).toBe(granted._id);
  expect(regranted?.status).toBe("active");
});

test("the last admin cannot be revoked", async () => {
  const { membership, asAdmin } = await setUpMemberships();

  await expect(
    asAdmin.mutation(api.memberships.revoke, { membershipId: membership._id }),
  ).rejects.toThrow("The last admin cannot be revoked");
});

test("revoking an inactive membership is a no-op", async () => {
  const { t, org, memberId, asAdmin } = await setUpMemberships();

  await asAdmin.mutation(api.memberships.grant, { userId: memberId });
  const granted = await membershipFor(t, org._id, memberId);

  if (!granted) throw new Error("Expected a granted membership");

  await asAdmin.mutation(api.memberships.revoke, { membershipId: granted._id });
  await asAdmin.mutation(api.memberships.revoke, { membershipId: granted._id });

  expect(await membershipFor(t, org._id, memberId)).toMatchObject({ status: "inactive" });
});
