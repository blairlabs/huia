import { v } from "convex/values";
import type { Infer } from "convex/values";
import * as Result from "effect/Result";
import { z } from "zod";
import { internal } from "@/convex/betterAuth/_generated/api";
import type { Doc } from "@/convex/betterAuth/_generated/dataModel";
import { internalMutation, mutation, query } from "@/convex/betterAuth/_generated/server";
import type { MutationCtx, QueryCtx } from "@/convex/betterAuth/_generated/server";
import { logSweep } from "@/convex/lib/log";
import { parseJson } from "@/shared/json";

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

/**
 * Parses a client-supplied URL string, or returns `null` when it isn't an absolute URL.
 *
 * The catch is the adapter for `new URL`, which signals an invalid string by throwing. It catches every
 * error because the Convex runtime's `URL` throws whatever its URL op raises, not a documented
 * `TypeError`, and self-hosted backends older than get-convex/convex-backend#510 lack `URL.parse`.
 */
function parseClientUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function urlClientHost(clientId: string): string | null {
  if (!clientId.startsWith("https://")) return null;

  return parseClientUrl(clientId)?.host ?? null;
}

function httpsIconUrl(icon: string | null | undefined): string | null {
  const trimmed = icon?.trim();
  const parsed = trimmed ? parseClientUrl(trimmed) : null;

  return parsed?.protocol === "https:" && parsed.hostname.length > 0 ? parsed.href : null;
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

/** Look up public display metadata for an enabled OAuth client (`Connected app`), or `null` if missing or disabled. */
export const client = query({
  args: { clientId: v.string() },
  returns: v.union(grantClientValidator, v.null()),
  handler: async (ctx, { clientId }) => {
    const found = await findClient(ctx, clientId);

    return found ? describeClient(found) : null;
  },
});

/** Return the active OAuth consent summary (`clientName`, `grantedAt`, `scopes`) for a user and enabled client, or `null`. */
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

/** List up to 50 active Connected app OAuth grants for a user, newest first, omitting disabled or missing clients. */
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

const grantSweepTable = v.union(
  v.literal("oauthConsent"),
  v.literal("verification"),
  v.literal("oauthRefreshToken"),
  v.literal("oauthAccessToken"),
);

const grantSweepScope = v.union(
  v.object({ kind: v.literal("all") }),
  v.object({ kind: v.literal("user"), userId: v.string() }),
  v.object({ kind: v.literal("client"), userId: v.string(), clientId: v.string() }),
);

const grantSweep = v.object({
  scope: grantSweepScope,
  table: grantSweepTable,
  cursor: v.union(v.string(), v.null()),
  startedAt: v.number(),
});

type GrantSweep = Infer<typeof grantSweep>;

type GrantSweepScope = Infer<typeof grantSweepScope>;

type SweepStepResult = { isDone: boolean; continueCursor: string | null };

type CodeOwner = { userId: string; clientId: string };

const authorizationCodeValue = z.object({
  type: z.literal("authorization_code"),
  userId: z.string(),
  query: z.object({ client_id: z.string() }),
});

function authorizationCodeOwner(value: string): CodeOwner | null {
  const raw = parseJson(value);

  if (Result.isFailure(raw)) return null;

  const parsed = authorizationCodeValue.safeParse(raw.success);

  return parsed.success
    ? { userId: parsed.data.userId, clientId: parsed.data.query.client_id }
    : null;
}

const SWEPT_TABLES = [
  "oauthConsent",
  "oauthRefreshToken",
  "oauthAccessToken",
  "verification",
] as const;

async function revocationCutoff(ctx: MutationCtx): Promise<number> {
  const newest = await Promise.all(
    SWEPT_TABLES.map(
      async (table) => (await ctx.db.query(table).order("desc").first())?._creationTime ?? 0,
    ),
  );

  return Math.max(Date.now(), ...newest);
}

function matchesScope(scope: GrantSweepScope, owner: CodeOwner): boolean {
  if (scope.kind === "all") return true;

  if (scope.kind === "user") return owner.userId === scope.userId;

  return owner.userId === scope.userId && owner.clientId === scope.clientId;
}

async function issuedAfterReconnect(
  ctx: MutationCtx,
  owner: CodeOwner,
  record: { _creationTime: number },
  startedAt: number,
): Promise<boolean> {
  if (record._creationTime <= startedAt) return false;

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
    consent._creationTime <= record._creationTime
  );
}

async function readConsentBatch(ctx: MutationCtx, scope: GrantSweepScope, startedAt: number) {
  if (scope.kind === "all") {
    return await ctx.db
      .query("oauthConsent")
      .withIndex("by_creation_time", (q) => q.lte("_creationTime", startedAt))
      .take(DELETE_BATCH);
  }

  if (scope.kind === "user") {
    return await ctx.db
      .query("oauthConsent")
      .withIndex("userId", (q) => q.eq("userId", scope.userId).lte("_creationTime", startedAt))
      .take(DELETE_BATCH);
  }

  return await ctx.db
    .query("oauthConsent")
    .withIndex("clientId_userId", (q) =>
      q.eq("clientId", scope.clientId).eq("userId", scope.userId).lte("_creationTime", startedAt),
    )
    .take(DELETE_BATCH);
}

async function deleteConsentBatch(
  ctx: MutationCtx,
  scope: GrantSweepScope,
  startedAt: number,
): Promise<number> {
  const rows = await readConsentBatch(ctx, scope, startedAt);

  await Promise.all(rows.map((row) => ctx.db.delete("oauthConsent", row._id)));

  return rows.length;
}

type TokenTable = "oauthRefreshToken" | "oauthAccessToken";

async function deletePreRevocationTokenBatch(
  ctx: MutationCtx,
  table: TokenTable,
  scope: GrantSweepScope,
  startedAt: number,
): Promise<boolean> {
  if (scope.kind === "all") {
    const rows = await ctx.db
      .query(table)
      .withIndex("by_creation_time", (q) => q.lte("_creationTime", startedAt))
      .take(DELETE_BATCH);

    await Promise.all(rows.map((row) => ctx.db.delete(table, row._id)));

    return rows.length === DELETE_BATCH;
  }

  const rows = await ctx.db
    .query(table)
    .withIndex("userId", (q) => q.eq("userId", scope.userId).lte("_creationTime", startedAt))
    .take(DELETE_BATCH);

  await Promise.all(
    rows.flatMap((row) =>
      scope.kind === "user" || row.clientId === scope.clientId
        ? [ctx.db.delete(table, row._id)]
        : [],
    ),
  );

  return rows.length === DELETE_BATCH;
}

async function sweepPendingCodes(ctx: MutationCtx, sweep: GrantSweep): Promise<SweepStepResult> {
  const result = await ctx.db
    .query("verification")
    .withIndex("expiresAt", (q) => q.gt("expiresAt", sweep.startedAt))
    .paginate({ numItems: DELETE_BATCH, cursor: sweep.cursor });

  await Promise.all(
    result.page.map(async (row) => {
      const owner = authorizationCodeOwner(row.value);

      if (!owner || !matchesScope(sweep.scope, owner)) return;

      if (await issuedAfterReconnect(ctx, owner, row, sweep.startedAt)) return;

      await ctx.db.delete("verification", row._id);
    }),
  );

  return result;
}

async function sweepTokenTable(
  ctx: MutationCtx,
  table: TokenTable,
  sweep: GrantSweep,
): Promise<SweepStepResult> {
  const { scope } = sweep;

  const page =
    scope.kind === "all"
      ? await ctx.db
          .query(table)
          .withIndex("by_creation_time")
          .paginate({ numItems: DELETE_BATCH, cursor: sweep.cursor })
      : await ctx.db
          .query(table)
          .withIndex("userId", (q) => q.eq("userId", scope.userId))
          .paginate({ numItems: DELETE_BATCH, cursor: sweep.cursor });

  await Promise.all(
    page.page.flatMap((row) =>
      scope.kind === "client" && row.clientId !== scope.clientId
        ? []
        : [ctx.db.delete(table, row._id)],
    ),
  );

  return page;
}

async function sweepGrantPage(ctx: MutationCtx, sweep: GrantSweep): Promise<SweepStepResult> {
  if (sweep.table === "oauthConsent") {
    const deleted = await deleteConsentBatch(ctx, sweep.scope, sweep.startedAt);

    return { isDone: deleted < DELETE_BATCH, continueCursor: null };
  }

  if (sweep.table === "verification") return await sweepPendingCodes(ctx, sweep);

  return await sweepTokenTable(ctx, sweep.table, sweep);
}

const NEXT_SWEEP_TABLE = {
  oauthConsent: "verification",
  verification: "oauthRefreshToken",
  oauthRefreshToken: "oauthAccessToken",
  oauthAccessToken: null,
} as const;

async function sweepGrantRecords(
  ctx: MutationCtx,
  sweep: GrantSweep,
  options?: { readonly skipTokensWhenSynchronous: boolean },
) {
  let current: GrantSweep | null = sweep;

  while (current) {
    const step = await sweepGrantPage(ctx, current);

    if (!step.isDone) {
      await ctx.scheduler.runAfter(0, internal.oauthGrants.continueRevokingGrant, {
        ...current,
        cursor: step.continueCursor,
      });

      return null;
    }

    if (current.table === "verification" && options?.skipTokensWhenSynchronous) {
      return null;
    }

    const table: GrantSweep["table"] | null = NEXT_SWEEP_TABLE[current.table];

    current = table ? { ...current, table, cursor: null } : null;
  }

  return null;
}

async function startGrantRevocation(ctx: MutationCtx, scope: GrantSweepScope): Promise<boolean> {
  const startedAt = await revocationCutoff(ctx);

  const [deletedConsents, moreRefreshTokens, moreAccessTokens] = await Promise.all([
    deleteConsentBatch(ctx, scope, startedAt),
    deletePreRevocationTokenBatch(ctx, "oauthRefreshToken", scope, startedAt),
    deletePreRevocationTokenBatch(ctx, "oauthAccessToken", scope, startedAt),
  ]);

  if (deletedConsents === DELETE_BATCH) {
    await ctx.scheduler.runAfter(0, internal.oauthGrants.continueRevokingGrant, {
      scope,
      table: "oauthConsent",
      cursor: null,
      startedAt,
    });

    return true;
  }

  await sweepGrantRecords(
    ctx,
    { scope, table: "verification", cursor: null, startedAt },
    { skipTokensWhenSynchronous: !moreRefreshTokens && !moreAccessTokens },
  );

  return deletedConsents > 0;
}

/** Continue deleting OAuth consents, pending authorization codes, and tokens across scheduled revocation batches. */
export const continueRevokingGrant = internalMutation({
  args: grantSweep.fields,
  returns: v.null(),
  handler: async (ctx, args) => await sweepGrantRecords(ctx, args),
});

/** Revoke a user's Connected app grant for a single OAuth client, sweeping its consents, pending codes, and tokens. */
export const revokeGrant = mutation({
  args: { userId: v.string(), clientId: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { userId, clientId }) =>
    await startGrantRevocation(ctx, { kind: "client", userId, clientId }),
});

/** Revoke all Connected app OAuth grants, pending authorization codes, and tokens for a user. */
export const revokeUserGrants = mutation({
  args: { userId: v.string() },
  returns: v.null(),
  handler: async (ctx, { userId }) => {
    await startGrantRevocation(ctx, { kind: "user", userId });

    return null;
  },
});

/** Revoke every Connected app OAuth grant, pending authorization code, and token across all users. */
export const revokeAllGrants = mutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    await startGrantRevocation(ctx, { kind: "all" });

    return null;
  },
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

  logSweep("Deleted expired OAuth tokens", {
    refreshTokensDeleted: expiredRefresh.length,
    accessTokensDeleted: expiredAccess.length,
  });

  if (expiredRefresh.length === TOKEN_SWEEP_BATCH || expiredAccess.length === TOKEN_SWEEP_BATCH) {
    await ctx.scheduler.runAfter(0, internal.oauthGrants.continueSweepingExpiredOAuthTokens, {
      now,
    });
  }

  return null;
}

/** Delete expired OAuth refresh and access tokens in batches as of `now` (defaulting to the current time), scheduling continuation when needed. */
export const sweepExpiredOAuthTokens = mutation({
  args: { now: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, { now }) => await sweepExpiredOAuthTokenBatch(ctx, now ?? Date.now()),
});

/** Continue deleting expired OAuth refresh and access tokens prior to `now` in scheduled batches. */
export const continueSweepingExpiredOAuthTokens = internalMutation({
  args: { now: v.number() },
  returns: v.null(),
  handler: async (ctx, { now }) => await sweepExpiredOAuthTokenBatch(ctx, now),
});
