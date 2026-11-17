import { v } from "convex/values";
import { internal } from "@/convex/_generated/api";
import {
  action,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "@/convex/_generated/server";
import { requireAdminOrganization } from "@/convex/lib/auth";
import {
  allowlistEndpoint,
  findAllowlist,
  recordAllowlistCheckFailure,
  recordAllowlistTestResult,
  requestAllowlist,
  type AllowlistEndpoint,
} from "@/convex/lib/allowlist";
import { MAX_NOTIFICATIONS_PER_ORG } from "@/convex/notifications/notificationLimits";
import { parseOrThrow } from "@/convex/lib/zodMutations";
import {
  allowlistLinkUrlSchema,
  allowlistMessageSchema,
  allowlistUrlSchema,
  newAllowlistSecret,
  type AllowlistVerdict,
} from "@/shared/allowlist";
import { personEmailSchema } from "@/shared/person";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";

async function upsertAllowlist(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  patch: Partial<Omit<Doc<"allowlists">, "_id" | "_creationTime" | "orgId" | "revision">>,
): Promise<void> {
  const existing = await findAllowlist(ctx, orgId);
  const updatedAt = Date.now();

  if (existing) {
    const changesEndpoint =
      ("url" in patch && patch.url !== existing.url) ||
      ("secret" in patch && patch.secret !== existing.secret);

    await ctx.db.patch("allowlists", existing._id, {
      ...patch,
      revision: changesEndpoint ? existing.revision + 1 : existing.revision,
      updatedAt,
    });

    return;
  }

  await ctx.db.insert("allowlists", { orgId, ...patch, revision: 0, updatedAt });
}

export const getSettings = query({
  args: {},
  handler: async (ctx) => {
    const org = await requireAdminOrganization(ctx);
    const allowlist = await findAllowlist(ctx, org._id);

    const notifications = await ctx.db
      .query("notifications")
      .withIndex("by_orgId", (q) => q.eq("orgId", org._id))
      .take(MAX_NOTIFICATIONS_PER_ORG);

    return {
      url: allowlist?.url ?? null,
      hasSecret: allowlist?.secret !== undefined,
      refusalMessage: allowlist?.refusalMessage ?? null,
      refusalLinkUrl: allowlist?.refusalLinkUrl ?? null,
      lastError: allowlist?.lastError ?? null,
      lastErrorAt: allowlist?.lastErrorAt ?? null,
      notifiesOnCheckFailure: notifications.some((notification) =>
        notification.enabledEvents.includes("allowlist.check_failed"),
      ),
    };
  },
});

export const update = mutation({
  args: {
    url: v.optional(v.string()),
    refusalMessage: v.optional(v.string()),
    refusalLinkUrl: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const org = await requireAdminOrganization(ctx);
    const patch: Partial<Doc<"allowlists">> = {};

    if (args.url !== undefined) patch.url = parseOrThrow(allowlistUrlSchema, args.url);

    if (args.refusalMessage !== undefined) {
      patch.refusalMessage = parseOrThrow(allowlistMessageSchema, args.refusalMessage) || undefined;
    }

    if (args.refusalLinkUrl !== undefined) {
      patch.refusalLinkUrl = parseOrThrow(allowlistLinkUrlSchema, args.refusalLinkUrl);
    }

    await upsertAllowlist(ctx, org._id, patch);
  },
});

export const regenerateSecret = mutation({
  args: {},
  handler: async (ctx) => {
    const org = await requireAdminOrganization(ctx);
    const secret = newAllowlistSecret();

    await upsertAllowlist(ctx, org._id, { secret });

    return secret;
  },
});

export const endpointForTest = internalQuery({
  args: {},
  handler: async (ctx) => {
    const org = await requireAdminOrganization(ctx);

    return { orgId: org._id, endpoint: allowlistEndpoint(await findAllowlist(ctx, org._id)) };
  },
});

export const recordCheckFailure = internalMutation({
  args: { orgId: v.id("organizations"), error: v.string() },
  handler: async (ctx, { orgId, error }) => {
    await recordAllowlistCheckFailure(ctx, orgId, error);
  },
});

export const recordTestResult = internalMutation({
  args: { orgId: v.id("organizations"), error: v.union(v.string(), v.null()) },
  handler: async (ctx, { orgId, error }) => {
    await recordAllowlistTestResult(ctx, orgId, error);
  },
});

// eslint-disable-next-line @convex-dev/require-access-control -- authorisation runs in internal.allowlist.endpointForTest.
export const test = action({
  args: { email: v.string() },
  handler: async (ctx, args): Promise<AllowlistVerdict> => {
    const email = parseOrThrow(personEmailSchema, args.email);

    const { orgId, endpoint }: { orgId: Id<"organizations">; endpoint: AllowlistEndpoint | null } =
      await ctx.runQuery(internal.allowlist.endpointForTest, {});

    if (!endpoint) return { kind: "error", error: "Save the URL and generate a secret first" };

    const verdict = await requestAllowlist(endpoint, email);

    await ctx.runMutation(internal.allowlist.recordTestResult, {
      orgId,
      error: verdict.kind === "error" ? verdict.error : null,
    });

    return verdict;
  },
});
