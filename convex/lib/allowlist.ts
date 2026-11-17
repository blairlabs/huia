import { internal } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { ActionCtx, MutationCtx, QueryCtx } from "@/convex/_generated/server";
import {
  ALLOWLIST_TIMEOUT_MS,
  DEFAULT_ALLOWLIST_REFUSAL_MESSAGE,
  allowlistVerdictFromResponse,
  type AllowlistRefusal,
  type AllowlistVerdict,
} from "@/shared/allowlist";

export type AllowlistEndpoint = { url: string; secret: string };

export type AllowlistCheckNeeded = {
  kind: "allowlist-check";
  orgId: Id<"organizations">;
  email: string;
  endpoint: AllowlistEndpoint;
  refusal: { message: string; linkUrl: string | null };
};

export async function findAllowlist(
  ctx: QueryCtx | MutationCtx,
  orgId: Id<"organizations">,
): Promise<Doc<"allowlists"> | null> {
  return await ctx.db
    .query("allowlists")
    .withIndex("by_org", (q) => q.eq("orgId", orgId))
    .unique();
}

export function allowlistEndpoint(allowlist: Doc<"allowlists"> | null): AllowlistEndpoint | null {
  return allowlist?.url && allowlist.secret
    ? { url: allowlist.url, secret: allowlist.secret }
    : null;
}

export async function recordAllowlistError(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  error: string | null,
): Promise<void> {
  const allowlist = await findAllowlist(ctx, orgId);

  if (!allowlist) return;

  const now = Date.now();

  await ctx.db.patch("allowlists", allowlist._id, {
    lastError: error ?? undefined,
    lastErrorAt: error === null ? undefined : now,
    updatedAt: now,
  });
}

export async function allowlistGate(
  ctx: MutationCtx,
  event: Doc<"events">,
  email: string,
  allowlistChecked: boolean,
): Promise<AllowlistCheckNeeded | AllowlistRefusal | null> {
  if (!event.allowlistOnly || allowlistChecked) return null;

  const allowlist = await findAllowlist(ctx, event.orgId);
  const endpoint = allowlistEndpoint(allowlist);

  if (!allowlist || !endpoint) {
    await recordAllowlistError(ctx, event.orgId, "The Allowlist URL or secret isn't saved");

    return { kind: "allowlist-unavailable" };
  }

  return {
    kind: "allowlist-check",
    orgId: event.orgId,
    email,
    endpoint,
    refusal: {
      message: allowlist.refusalMessage || DEFAULT_ALLOWLIST_REFUSAL_MESSAGE,
      linkUrl: allowlist.refusalLinkUrl ?? null,
    },
  };
}

export async function requestAllowlist(
  endpoint: AllowlistEndpoint,
  email: string,
): Promise<AllowlistVerdict> {
  try {
    const response = await fetch(endpoint.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${endpoint.secret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email }),
      redirect: "manual",
      signal: AbortSignal.timeout(ALLOWLIST_TIMEOUT_MS),
    });

    return allowlistVerdictFromResponse(response.status, await response.text());
  } catch (err) {
    const timedOut = err instanceof DOMException && err.name === "TimeoutError";

    return { kind: "error", error: timedOut ? "timed out" : "couldn't connect" };
  }
}

function isCheckNeeded(result: { kind: string }): result is AllowlistCheckNeeded {
  return result.kind === "allowlist-check";
}

export async function runWithAllowlist<Result extends { kind: string }>(
  ctx: ActionCtx,
  run: (allowlistChecked: boolean) => Promise<Result | AllowlistCheckNeeded>,
): Promise<Result | AllowlistRefusal> {
  const first = await run(false);

  if (!isCheckNeeded(first)) return first;

  const verdict = await requestAllowlist(first.endpoint, first.email);

  if (verdict.kind === "error") {
    await ctx.runMutation(internal.allowlist.recordCheckError, {
      orgId: first.orgId,
      error: verdict.error,
    });

    return { kind: "allowlist-unavailable" };
  }

  if (verdict.kind === "not-allowed") {
    return { kind: "not-allowlisted", email: first.email, ...first.refusal };
  }

  const second = await run(true);

  if (isCheckNeeded(second)) throw new Error("The Allowlist check ran twice");

  return second;
}
