import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation } from "../_generated/server";
import type { MutationCtx, QueryCtx } from "../_generated/server";

const BADGE_REPRINT_DELETE_BATCH = 100;

export type BadgeReprintSummary = {
  count: number;
  lastReprintedAt: number;
  lastReprintedBy: string;
};

async function membershipDisplayName(
  ctx: QueryCtx,
  membershipId: Id<"memberships">,
): Promise<string> {
  const membership = await ctx.db.get("memberships", membershipId);

  if (!membership) return "An admin";

  const user = await ctx.db.get("users", membership.userId);

  return user?.name ?? user?.email ?? "An admin";
}

async function deleteBadgeReprintsBatch(
  ctx: MutationCtx,
  registrationId: Id<"registrations">,
): Promise<boolean> {
  const reprints = await ctx.db
    .query("badgeReprints")
    .withIndex("by_registration", (q) => q.eq("registrationId", registrationId))
    .take(BADGE_REPRINT_DELETE_BATCH);

  await Promise.all(reprints.map((reprint) => ctx.db.delete("badgeReprints", reprint._id)));

  return reprints.length === BADGE_REPRINT_DELETE_BATCH;
}

export async function deleteBadgeReprintsForRegistration(
  ctx: MutationCtx,
  registrationId: Id<"registrations">,
): Promise<void> {
  if (await deleteBadgeReprintsBatch(ctx, registrationId)) {
    await ctx.scheduler.runAfter(
      0,
      internal.lib.badgeReprints.deleteRegistrationBadgeReprintBatch,
      { registrationId },
    );
  }
}

export const deleteRegistrationBadgeReprintBatch = internalMutation({
  args: { registrationId: v.id("registrations") },
  handler: async (ctx, { registrationId }) => {
    await deleteBadgeReprintsForRegistration(ctx, registrationId);
  },
});

export async function attachBadgeReprintSummaries<T extends { ticket: Doc<"tickets"> | null }>(
  ctx: QueryCtx,
  rows: T[],
): Promise<(T & { badgeReprint: BadgeReprintSummary | null })[]> {
  const membershipIds = new Set<Id<"memberships">>();

  for (const row of rows) {
    if (row.ticket?.lastBadgeReprintedBy) membershipIds.add(row.ticket.lastBadgeReprintedBy);
  }

  const names = new Map<Id<"memberships">, string>();

  await Promise.all(
    [...membershipIds].map(async (membershipId) => {
      names.set(membershipId, await membershipDisplayName(ctx, membershipId));
    }),
  );

  return rows.map((row) => {
    const ticket = row.ticket;

    if (
      !ticket ||
      ticket.badgeReprintCount <= 0 ||
      ticket.lastBadgeReprintedAt === undefined ||
      ticket.lastBadgeReprintedBy === undefined
    ) {
      return { ...row, badgeReprint: null };
    }

    return {
      ...row,
      badgeReprint: {
        count: ticket.badgeReprintCount,
        lastReprintedAt: ticket.lastBadgeReprintedAt,
        lastReprintedBy: names.get(ticket.lastBadgeReprintedBy) ?? "An admin",
      },
    };
  });
}
