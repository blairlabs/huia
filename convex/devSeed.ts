import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id, TableNames } from "./_generated/dataModel";
import { internalAction, internalMutation } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import { insertEvent } from "./events";
import {
  seedEvents,
  seedInvitations,
  seedMemberships,
  seedOrgs,
  seedStripeAccountId,
  seedUsers,
  type SeedOrgKey,
  type SeedUserKey,
} from "./lib/devSeedFixtures";
import { isLocalDeployment } from "./lib/localMode";
import schema from "./schema";

// Local development data. Run through `pnpm db:seed` and `pnpm db:reset`
// (scripts/db.ts). Every function here refuses to run on a cloud deployment.

const DAY_MS = 24 * 60 * 60 * 1000;
const CLEAR_BATCH = 200;
const APP_TABLES = Object.keys(schema.tables) as TableNames[];

function assertLocalDeployment() {
  if (!isLocalDeployment()) {
    throw new ConvexError("Dev seed functions only run on a local Convex backend");
  }
}

function utcMidnightInDays(days: number): number {
  const now = new Date();
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) + days * DAY_MS;
}

function paragraph(text: string) {
  return {
    type: "doc" as const,
    content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  };
}

type SeededIds = {
  users: Record<SeedUserKey, Id<"users">>;
  orgs: Record<SeedOrgKey, Id<"organizations">>;
};

// Users, orgs, and memberships go through the same internal mutations the
// WorkOS webhook uses, so seeded rows hold the same invariants as real ones.
async function seedPeople(ctx: MutationCtx): Promise<SeededIds> {
  const users = {} as SeededIds["users"];
  for (const [key, user] of Object.entries(seedUsers)) {
    users[key as SeedUserKey] = await ctx.runMutation(internal.users.upsertFromWorkos, user);
  }

  const orgs = {} as SeededIds["orgs"];
  for (const [key, org] of Object.entries(seedOrgs)) {
    orgs[key as SeedOrgKey] = await ctx.runMutation(internal.organizations.upsertFromWorkos, {
      workosOrgId: org.workosOrgId,
      name: org.name,
    });
  }

  for (const membership of seedMemberships) {
    await ctx.runMutation(internal.organizations.upsertMembershipFromWorkos, {
      workosMembershipId: membership.workosMembershipId,
      workosOrgId: seedOrgs[membership.org].workosOrgId,
      workosUserId: seedUsers[membership.user].workosUserId,
      role: membership.role,
      status: "active",
    });
  }

  for (const invitation of seedInvitations) {
    await ctx.runMutation(internal.users.upsertFromWorkos, {
      workosUserId: invitation.workosUserId,
      email: invitation.email,
    });
    await ctx.runMutation(internal.organizations.upsertMembershipFromWorkos, {
      workosMembershipId: invitation.workosMembershipId,
      workosOrgId: seedOrgs[invitation.org].workosOrgId,
      workosUserId: invitation.workosUserId,
      role: "member",
      status: "pending",
    });
  }

  return { users, orgs };
}

// Links each `stripeConnected` org to the account the Stripe emulator seeds
// for it, already payments-enabled, through the mutations Connect uses.
async function linkStripeAccounts(ctx: MutationCtx, orgs: SeededIds["orgs"]) {
  for (const [key, org] of Object.entries(seedOrgs)) {
    if (!org.stripeConnected) continue;
    const stripeAccountId = seedStripeAccountId(key as SeedOrgKey);
    await ctx.runMutation(internal.organizations.setStripeAccountId, {
      orgId: orgs[key as SeedOrgKey],
      stripeAccountId,
    });
    await ctx.runMutation(internal.organizations.updateStripeStatus, {
      stripeAccountId,
      paymentsEnabled: true,
    });
  }
}

async function seedEventsForOrgs(ctx: MutationCtx, ids: SeededIds) {
  for (const event of seedEvents) {
    const startDate = utcMidnightInDays(event.startInDays);
    const durationDays = event.durationDays ?? 1;
    await insertEvent(ctx, {
      orgId: ids.orgs[event.org],
      name: event.name,
      status: event.status,
      ticketPriceCents: event.ticketPriceCents,
      location: event.location,
      startDate,
      endDate: durationDays > 1 ? startDate + (durationDays - 1) * DAY_MS : undefined,
      description: paragraph(event.summary),
    });
  }
}

/** Writes the fixed dataset. Does nothing if the seed owner already exists. */
export const seed = internalMutation({
  args: {},
  handler: async (ctx): Promise<{ seeded: boolean }> => {
    assertLocalDeployment();
    const existing = await ctx.db
      .query("users")
      .withIndex("by_workos_id", (q) => q.eq("workosUserId", seedUsers.olivia.workosUserId))
      .unique();
    if (existing) return { seeded: false };

    const ids = await seedPeople(ctx);
    await linkStripeAccounts(ctx, ids.orgs);
    await seedEventsForOrgs(ctx, ids);
    return { seeded: true };
  },
});

/** Deletes up to one batch from `table`. Returns true once the table is empty. */
export const clearTableBatch = internalMutation({
  args: { table: v.string() },
  handler: async (ctx, { table }): Promise<boolean> => {
    assertLocalDeployment();
    const tableName = APP_TABLES.find((name) => name === table);
    if (!tableName) throw new ConvexError(`Unknown table ${table}`);
    const docs = await ctx.db.query(tableName).take(CLEAR_BATCH);
    await Promise.all(docs.map((doc) => ctx.db.delete(doc._id)));
    return docs.length < CLEAR_BATCH;
  },
});

/** Deletes up to one batch of stored files. Returns true once storage is empty. */
export const clearStorageBatch = internalMutation({
  args: {},
  handler: async (ctx): Promise<boolean> => {
    assertLocalDeployment();
    const files = await ctx.db.system.query("_storage").take(CLEAR_BATCH);
    await Promise.all(files.map((file) => ctx.storage.delete(file._id)));
    return files.length < CLEAR_BATCH;
  },
});

/**
 * Empties every app table and file storage, one batch per transaction.
 * Component data (the Resend queue) is left alone.
 */
export const reset = internalAction({
  args: {},
  handler: async (ctx): Promise<null> => {
    assertLocalDeployment();
    for (const table of APP_TABLES) {
      let empty = false;
      while (!empty) {
        empty = await ctx.runMutation(internal.devSeed.clearTableBatch, { table });
      }
    }
    let storageEmpty = false;
    while (!storageEmpty) {
      storageEmpty = await ctx.runMutation(internal.devSeed.clearStorageBatch, {});
    }
    return null;
  },
});
