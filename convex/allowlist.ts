import { v } from "convex/values";
import * as Effect from "effect/Effect";
import * as Match from "effect/Match";
import { internal } from "@/convex/_generated/api";
import { internalMutation, internalQuery } from "@/convex/_generated/server";
import { memberAction, memberMutation, memberQuery } from "@/convex/lib/functions";
import {
  allowlistEndpoint,
  findAllowlist,
  recordAllowlistCheckFailure,
  recordAllowlistTestResult,
} from "@/convex/lib/allowlist";
import type { AllowlistEndpoint } from "@/convex/lib/allowlist";
import { runConvexAction } from "@/convex/lib/actionRuntime";
import { AllowlistClient, allowlistRequestErrorVerdict } from "@/convex/lib/allowlistClient";
import { deliverableNotifications } from "@/convex/notifications/notificationDelivery";
import { parseOrThrow } from "@/convex/lib/zodMutations";
import {
  allowlistLinkUrlSchema,
  allowlistMessageSchema,
  allowlistUrlSchema,
  newAllowlistSecret,
} from "@/shared/allowlist";
import type { AllowlistVerdict } from "@/shared/allowlist";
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

/** Fetch the organisation's Allowlist settings and failure notification status, omitting the secret value. */
export const getSettings = memberQuery({
  permission: "allowlist:manage",
  args: {},
  handler: async (ctx) => {
    const allowlist = await findAllowlist(ctx, ctx.org._id);

    return {
      url: allowlist?.url ?? null,
      hasSecret: allowlist?.secret !== undefined,
      refusalMessage: allowlist?.refusalMessage ?? null,
      refusalLinkUrl: allowlist?.refusalLinkUrl ?? null,
      lastError: allowlist?.lastError ?? null,
      lastErrorAt: allowlist?.lastErrorAt ?? null,
      notifiesOnCheckFailure:
        (await deliverableNotifications(ctx, ctx.org._id, "allowlist.check_failed")).length > 0,
    };
  },
});

/** Update the organisation's Allowlist endpoint URL, refusal message, or refusal link, bumping the revision if the URL changes. */
export const update = memberMutation({
  permission: "allowlist:manage",
  audit: { action: "Edited allowlist settings", table: "allowlists" },
  args: {
    url: v.optional(v.string()),
    refusalMessage: v.optional(v.string()),
    refusalLinkUrl: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const patch: Partial<Doc<"allowlists">> = {};

    if (args.url !== undefined) patch.url = parseOrThrow(allowlistUrlSchema, args.url);

    if (args.refusalMessage !== undefined) {
      patch.refusalMessage = parseOrThrow(allowlistMessageSchema, args.refusalMessage) || undefined;
    }

    if (args.refusalLinkUrl !== undefined) {
      patch.refusalLinkUrl = parseOrThrow(allowlistLinkUrlSchema, args.refusalLinkUrl);
    }

    await upsertAllowlist(ctx, ctx.org._id, patch);
  },
});

/** Generate and save a new Allowlist bearer secret for the organisation, returning the plaintext secret. */
export const regenerateSecret = memberMutation({
  permission: "allowlist:manage",
  audit: { action: "Regenerated allowlist secret", table: "allowlists" },
  args: {},
  handler: async (ctx) => {
    const secret = newAllowlistSecret();

    await upsertAllowlist(ctx, ctx.org._id, { secret });

    return secret;
  },
});

/** Load an organisation's configured Allowlist endpoint URL and secret for testing, with `endpoint` `null` if incomplete. */
export const endpointForTest = internalQuery({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    return { orgId, endpoint: allowlistEndpoint(await findAllowlist(ctx, orgId)) };
  },
});

/** Record an Allowlist endpoint check failure and schedule a failure Notification when cooled down. */
export const recordCheckFailure = internalMutation({
  args: { orgId: v.id("organizations"), error: v.string() },
  handler: async (ctx, { orgId, error }) => {
    await recordAllowlistCheckFailure(ctx, orgId, error);
  },
});

/** Store an Allowlist test error on the organisation's Allowlist record, or clear error state when `error` is `null`. */
export const recordTestResult = internalMutation({
  args: { orgId: v.id("organizations"), error: v.union(v.string(), v.null()) },
  handler: async (ctx, { orgId, error }) => {
    await recordAllowlistTestResult(ctx, orgId, error);
  },
});

/** Test an email address against the organisation's Allowlist endpoint, persist the result, and return the verdict. */
export const test = memberAction({
  permission: "allowlist:manage",
  args: { email: v.string() },
  handler: async (ctx, args): Promise<AllowlistVerdict> => {
    const email = parseOrThrow(personEmailSchema, args.email);

    const { orgId, endpoint }: { orgId: Id<"organizations">; endpoint: AllowlistEndpoint | null } =
      await ctx.runQuery(internal.allowlist.endpointForTest, { orgId: ctx.org._id });

    if (!endpoint) return { kind: "error", error: "Save the URL and generate a secret first" };

    const verdict = await runConvexAction(
      Effect.flatMap(AllowlistClient, (allowlist) => allowlist.check(endpoint, email)),
      Match.valueTags({ AllowlistRequestError: allowlistRequestErrorVerdict }),
    );

    await ctx.runMutation(internal.allowlist.recordTestResult, {
      orgId,
      error: verdict.kind === "error" ? verdict.error : null,
    });

    return verdict;
  },
});
