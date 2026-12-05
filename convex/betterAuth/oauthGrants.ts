import type { PaginationResult } from "convex/server";
import { v, type Infer } from "convex/values";
import { z } from "zod";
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

const TOKEN_SWEEP_BATCH = 200;

const grantClientValidator = v.object({
  clientId: v.string(),
  name: v.string(),
  uri: v.union(v.string(), v.null()),
  verifiedHost: v.union(v.string(), v.null()),
  iconUrl: v.union(v.string(), v.null()),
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

function httpsIconUrl(icon: string | null | undefined): string | null {
  const trimmed = icon?.trim();

  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);

    return parsed.protocol === "https:" && parsed.hostname.length > 0 ? parsed.href : null;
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
    iconUrl: verifiedHost ? httpsIconUrl(client.icon) : null,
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
  returns: v.union(
    v.object({ clientName: v.string(), grantedAt: v.number(), scopes: v.array(v.string()) }),
    v.null(),
  ),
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
      scopes: consent.scopes,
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

const grantRecordTable = v.union(
  v.literal("verification"),
  v.literal("oauthRefreshToken"),
  v.literal("oauthAccessToken"),
);

const grantSweep = v.object({
  userId: v.string(),
  clientId: v.optional(v.string()),
  table: grantRecordTable,
  cursor: v.union(v.string(), v.null()),
  startedAt: v.number(),
});

type GrantSweep = Infer<typeof grantSweep>;

type CodeOwner = { userId: string; clientId: string };

const authorizationCodeValue = z.object({
  type: z.literal("authorization_code"),
  userId: z.string(),
  query: z.object({ client_id: z.string() }),
});

function authorizationCodeOwner(value: string): CodeOwner | null {
  let raw: unknown;

  try {
    raw = JSON.parse(value);
  } catch {
    return null;
  }

  const parsed = authorizationCodeValue.safeParse(raw);

  return parsed.success
    ? { userId: parsed.data.userId, clientId: parsed.data.query.client_id }
    : null;
}

const SWEPT_TABLES = ["oauthConsent", "verification"] as const;

async function revocationCutoff(ctx: MutationCtx): Promise<number> {
  const newest = await Promise.all(
    SWEPT_TABLES.map(
      async (table) => (await ctx.db.query(table).order("desc").first())?._creationTime ?? 0,
    ),
  );

  return Math.max(Date.now(), ...newest);
}

async function issuedAfterReconnect(
  ctx: MutationCtx,
  owner: CodeOwner,
  code: { _creationTime: number },
  startedAt: number,
) {
  const consent = await ctx.db
    .query("oauthConsent")
    .withIndex("clientId_userId", (q) =>
      q.eq("clientId", owner.clientId).eq("userId", owner.userId),
    )
    .order("desc")
    .first();

  return (
    consent !== null &&
    consent._creationTime > startedAt &&
    consent._creationTime <= code._creationTime
  );
}

async function sweepPendingCodes(
  ctx: MutationCtx,
  page: { cursor: string | null; startedAt: number },
  matches: (owner: CodeOwner) => boolean,
) {
  const result = await ctx.db
    .query("verification")
    .withIndex("expiresAt", (q) => q.gt("expiresAt", page.startedAt))
    .paginate({ numItems: DELETE_BATCH, cursor: page.cursor });

  await Promise.all(
    result.page.map(async (row) => {
      const owner = authorizationCodeOwner(row.value);

      if (!owner || !matches(owner)) return;

      if (await issuedAfterReconnect(ctx, owner, row, page.startedAt)) return;

      await ctx.db.delete("verification", row._id);
    }),
  );

  return result;
}

async function sweepRefreshTokens(ctx: MutationCtx, sweep: GrantSweep) {
  const page = await ctx.db
    .query("oauthRefreshToken")
    .withIndex("userId", (q) => q.eq("userId", sweep.userId))
    .paginate({ numItems: DELETE_BATCH, cursor: sweep.cursor });

  await Promise.all(
    page.page.flatMap((row) =>
      sweep.clientId === undefined || row.clientId === sweep.clientId
        ? [ctx.db.delete("oauthRefreshToken", row._id)]
        : [],
    ),
  );

  return page;
}

async function sweepAccessTokens(ctx: MutationCtx, sweep: GrantSweep) {
  const page = await ctx.db
    .query("oauthAccessToken")
    .withIndex("userId", (q) => q.eq("userId", sweep.userId))
    .paginate({ numItems: DELETE_BATCH, cursor: sweep.cursor });

  await Promise.all(
    page.page.flatMap((row) =>
      sweep.clientId === undefined || row.clientId === sweep.clientId
        ? [ctx.db.delete("oauthAccessToken", row._id)]
        : [],
    ),
  );

  return page;
}

function sweepGrantPage(ctx: MutationCtx, sweep: GrantSweep) {
  if (sweep.table === "verification") {
    return sweepPendingCodes(
      ctx,
      sweep,
      (owner) =>
        owner.userId === sweep.userId &&
        (sweep.clientId === undefined || owner.clientId === sweep.clientId),
    );
  }

  return sweep.table === "oauthRefreshToken"
    ? sweepRefreshTokens(ctx, sweep)
    : sweepAccessTokens(ctx, sweep);
}

const NEXT_GRANT_TABLE = {
  oauthRefreshToken: "oauthAccessToken",
  oauthAccessToken: "verification",
  verification: null,
} as const;

async function sweepGrantRecords(ctx: MutationCtx, sweep: GrantSweep) {
  let current: GrantSweep | null = sweep;

  while (current) {
    const page: PaginationResult<unknown> = await sweepGrantPage(ctx, current);

    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.oauthGrants.continueRevokingGrant, {
        ...current,
        cursor: page.continueCursor,
      });

      return null;
    }

    const table: GrantSweep["table"] | null = NEXT_GRANT_TABLE[current.table];

    current = table ? { ...current, table, cursor: null } : null;
  }

  return null;
}

export const continueRevokingGrant = internalMutation({
  args: grantSweep.fields,
  returns: v.null(),
  handler: sweepGrantRecords,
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

    await sweepGrantRecords(ctx, {
      userId,
      clientId,
      table: "oauthRefreshToken",
      cursor: null,
      startedAt: await revocationCutoff(ctx),
    });

    return consents.length > 0;
  },
});

async function deleteUserConsentBatch(ctx: MutationCtx, userId: string, startedAt: number) {
  const consents = await ctx.db
    .query("oauthConsent")
    .withIndex("userId", (q) => q.eq("userId", userId).lte("_creationTime", startedAt))
    .take(DELETE_BATCH);

  await Promise.all(consents.map((row) => ctx.db.delete("oauthConsent", row._id)));

  if (consents.length === DELETE_BATCH) {
    await ctx.scheduler.runAfter(0, internal.oauthGrants.continueRevokingUserConsents, {
      userId,
      startedAt,
    });
  }

  return null;
}

export const continueRevokingUserConsents = internalMutation({
  args: { userId: v.string(), startedAt: v.number() },
  returns: v.null(),
  handler: async (ctx, { userId, startedAt }) =>
    await deleteUserConsentBatch(ctx, userId, startedAt),
});

export const revokeUserGrants = mutation({
  args: { userId: v.string() },
  returns: v.null(),
  handler: async (ctx, { userId }) => {
    const startedAt = await revocationCutoff(ctx);

    await deleteUserConsentBatch(ctx, userId, startedAt);

    await sweepGrantRecords(ctx, { userId, table: "oauthRefreshToken", cursor: null, startedAt });

    return null;
  },
});

const allCodesSweep = v.object({ cursor: v.union(v.string(), v.null()), startedAt: v.number() });

async function sweepAllPendingCodes(ctx: MutationCtx, page: Infer<typeof allCodesSweep>) {
  const result = await sweepPendingCodes(ctx, page, () => true);

  if (!result.isDone) {
    await ctx.scheduler.runAfter(0, internal.oauthGrants.continueRevokingAllPendingCodes, {
      cursor: result.continueCursor,
      startedAt: page.startedAt,
    });
  }

  return null;
}

export const continueRevokingAllPendingCodes = internalMutation({
  args: allCodesSweep.fields,
  returns: v.null(),
  handler: sweepAllPendingCodes,
});

async function deleteBatch(
  ctx: MutationCtx,
  table: "oauthConsent" | "oauthRefreshToken" | "oauthAccessToken",
  createdBy?: number,
) {
  const rows = await ctx.db
    .query(table)
    .withIndex("by_creation_time", (q) =>
      createdBy === undefined ? q : q.lte("_creationTime", createdBy),
    )
    .take(DELETE_BATCH);

  await Promise.all(rows.map((row) => ctx.db.delete(table, row._id)));

  return rows.length === DELETE_BATCH;
}

async function revokeAllGrantsBatch(ctx: MutationCtx, { startedAt }: { startedAt: number }) {
  const more = await Promise.all([
    deleteBatch(ctx, "oauthConsent", startedAt),
    deleteBatch(ctx, "oauthRefreshToken"),
    deleteBatch(ctx, "oauthAccessToken"),
  ]);

  if (more.some(Boolean)) {
    await ctx.scheduler.runAfter(0, internal.oauthGrants.continueRevokingAllGrants, { startedAt });
  }

  return null;
}

export const revokeAllGrants = mutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const startedAt = await revocationCutoff(ctx);

    await sweepAllPendingCodes(ctx, { cursor: null, startedAt });

    return await revokeAllGrantsBatch(ctx, { startedAt });
  },
});

export const continueRevokingAllGrants = internalMutation({
  args: { startedAt: v.number() },
  returns: v.null(),
  handler: revokeAllGrantsBatch,
});

async function sweepExpiredOAuthTokenBatch(ctx: MutationCtx, now: number) {
  const [expiredRefresh, expiredAccess] = await Promise.all([
    ctx.db
      .query("oauthRefreshToken")
      .withIndex("expiresAt", (q) => q.gte("expiresAt", 0).lt("expiresAt", now))
      .take(TOKEN_SWEEP_BATCH),
    ctx.db
      .query("oauthAccessToken")
      .withIndex("expiresAt", (q) => q.gte("expiresAt", 0).lt("expiresAt", now))
      .take(TOKEN_SWEEP_BATCH),
  ]);

  await Promise.all([
    ...expiredRefresh.map((row) => ctx.db.delete("oauthRefreshToken", row._id)),
    ...expiredAccess.map((row) => ctx.db.delete("oauthAccessToken", row._id)),
  ]);

  if (expiredRefresh.length === TOKEN_SWEEP_BATCH || expiredAccess.length === TOKEN_SWEEP_BATCH) {
    await ctx.scheduler.runAfter(0, internal.oauthGrants.continueSweepingExpiredOAuthTokens, {
      now,
    });
  }

  return null;
}

export const sweepExpiredOAuthTokens = mutation({
  args: { now: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, { now }) => await sweepExpiredOAuthTokenBatch(ctx, now ?? Date.now()),
});

export const continueSweepingExpiredOAuthTokens = internalMutation({
  args: { now: v.number() },
  returns: v.null(),
  handler: async (ctx, { now }) => await sweepExpiredOAuthTokenBatch(ctx, now),
});
