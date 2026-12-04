import type { PaginationResult } from "convex/server";
import { v, type Infer } from "convex/values";
import { internal } from "@/convex/betterAuth/_generated/api";
import type { Doc } from "@/convex/betterAuth/_generated/dataModel";
import {
  internalMutation,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "@/convex/betterAuth/_generated/server";

const GRANT_LIST_LIMIT = 50;

const DELETE_BATCH = 256;

const grantClientValidator = v.object({
  clientId: v.string(),
  name: v.string(),
  uri: v.union(v.string(), v.null()),
  verifiedHost: v.union(v.string(), v.null()),
});

const grantValidator = v.object({
  client: grantClientValidator,
  scopes: v.array(v.string()),
  grantedAt: v.number(),
});

function urlClientHost(clientId: string): string | null {
  if (!clientId.startsWith("https://")) return null;

  try {
    return new URL(clientId).host;
  } catch {
    return null;
  }
}

function describeClient(client: Doc<"oauthClient">) {
  const verifiedHost = client.clientDiscoveryId ? urlClientHost(client.clientId) : null;

  return {
    clientId: client.clientId,
    name: client.name?.trim() || verifiedHost || "Unnamed app",
    uri: client.uri ?? null,
    verifiedHost,
  };
}

async function findClient(ctx: QueryCtx, clientId: string) {
  const client = await ctx.db
    .query("oauthClient")
    .withIndex("clientId", (q) => q.eq("clientId", clientId))
    .first();

  return client && !client.disabled ? client : null;
}

export const client = query({
  args: { clientId: v.string() },
  returns: v.union(grantClientValidator, v.null()),
  handler: async (ctx, { clientId }) => {
    const found = await findClient(ctx, clientId);

    return found ? describeClient(found) : null;
  },
});

export const activeGrant = query({
  args: { userId: v.string(), clientId: v.string() },
  returns: v.union(v.object({ clientName: v.string(), grantedAt: v.number() }), v.null()),
  handler: async (ctx, { userId, clientId }) => {
    const consent = await ctx.db
      .query("oauthConsent")
      .withIndex("clientId_userId", (q) => q.eq("clientId", clientId).eq("userId", userId))
      .first();

    if (!consent) return null;

    const found = await findClient(ctx, clientId);

    if (!found) return null;

    return {
      clientName: describeClient(found).name,
      grantedAt: consent._creationTime,
    };
  },
});

export const listForUser = query({
  args: { userId: v.string() },
  returns: v.array(grantValidator),
  handler: async (ctx, { userId }) => {
    const consents = await ctx.db
      .query("oauthConsent")
      .withIndex("userId", (q) => q.eq("userId", userId))
      .order("desc")
      .take(GRANT_LIST_LIMIT);

    const grants = await Promise.all(
      consents.map(async (consent) => {
        const found = await findClient(ctx, consent.clientId);

        if (!found) return [];

        return [
          {
            client: describeClient(found),
            scopes: consent.scopes,
            grantedAt: consent.updatedAt ?? consent.createdAt ?? consent._creationTime,
          },
        ];
      }),
    );

    return grants.flat();
  },
});

const tokenTable = v.union(v.literal("oauthRefreshToken"), v.literal("oauthAccessToken"));

const tokenSweep = v.object({
  userId: v.string(),
  clientId: v.string(),
  table: tokenTable,
  cursor: v.union(v.string(), v.null()),
});

type TokenSweep = Infer<typeof tokenSweep>;

async function sweepRefreshTokens(ctx: MutationCtx, sweep: TokenSweep) {
  const page = await ctx.db
    .query("oauthRefreshToken")
    .withIndex("userId", (q) => q.eq("userId", sweep.userId))
    .paginate({ numItems: DELETE_BATCH, cursor: sweep.cursor });

  await Promise.all(
    page.page.flatMap((row) =>
      row.clientId === sweep.clientId ? [ctx.db.delete("oauthRefreshToken", row._id)] : [],
    ),
  );

  return page;
}

async function sweepAccessTokens(ctx: MutationCtx, sweep: TokenSweep) {
  const page = await ctx.db
    .query("oauthAccessToken")
    .withIndex("userId", (q) => q.eq("userId", sweep.userId))
    .paginate({ numItems: DELETE_BATCH, cursor: sweep.cursor });

  await Promise.all(
    page.page.flatMap((row) =>
      row.clientId === sweep.clientId ? [ctx.db.delete("oauthAccessToken", row._id)] : [],
    ),
  );

  return page;
}

function nextSweep(sweep: TokenSweep, page: PaginationResult<unknown>): TokenSweep | null {
  if (!page.isDone) return { ...sweep, cursor: page.continueCursor };

  return sweep.table === "oauthRefreshToken"
    ? { ...sweep, table: "oauthAccessToken", cursor: null }
    : null;
}

async function sweepGrantTokens(ctx: MutationCtx, sweep: TokenSweep) {
  const page =
    sweep.table === "oauthRefreshToken"
      ? await sweepRefreshTokens(ctx, sweep)
      : await sweepAccessTokens(ctx, sweep);

  const next = nextSweep(sweep, page);

  if (next) await ctx.scheduler.runAfter(0, internal.oauthGrants.continueRevokingGrant, next);

  return null;
}

export const continueRevokingGrant = internalMutation({
  args: tokenSweep.fields,
  returns: v.null(),
  handler: sweepGrantTokens,
});

export const revokeGrant = mutation({
  args: { userId: v.string(), clientId: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { userId, clientId }) => {
    const consents = await ctx.db
      .query("oauthConsent")
      .withIndex("clientId_userId", (q) => q.eq("clientId", clientId).eq("userId", userId))
      .take(DELETE_BATCH);

    await Promise.all(consents.map((row) => ctx.db.delete("oauthConsent", row._id)));
    await sweepGrantTokens(ctx, { userId, clientId, table: "oauthRefreshToken", cursor: null });

    return consents.length > 0;
  },
});

async function deleteBatch(
  ctx: MutationCtx,
  table: "oauthConsent" | "oauthRefreshToken" | "oauthAccessToken",
) {
  const rows = await ctx.db.query(table).take(DELETE_BATCH);

  await Promise.all(rows.map((row) => ctx.db.delete(table, row._id)));

  return rows.length === DELETE_BATCH;
}

async function revokeAllGrantsBatch(ctx: MutationCtx) {
  const more = await Promise.all([
    deleteBatch(ctx, "oauthConsent"),
    deleteBatch(ctx, "oauthRefreshToken"),
    deleteBatch(ctx, "oauthAccessToken"),
  ]);

  if (more.some(Boolean)) {
    await ctx.scheduler.runAfter(0, internal.oauthGrants.continueRevokingAllGrants, {});
  }

  return null;
}

export const revokeAllGrants = mutation({
  args: {},
  returns: v.null(),
  handler: revokeAllGrantsBatch,
});

export const continueRevokingAllGrants = internalMutation({
  args: {},
  returns: v.null(),
  handler: revokeAllGrantsBatch,
});
