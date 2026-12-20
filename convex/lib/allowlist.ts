import { internal } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { ActionCtx, MutationCtx, QueryCtx } from "@/convex/_generated/server";
import {
  allowlistSettingsUrl,
  scheduleEventNotification,
} from "@/convex/notifications/notificationTriggers";
import {
  ALLOWLIST_TIMEOUT_MS,
  DEFAULT_ALLOWLIST_REFUSAL_MESSAGE,
  allowlistVerdictFromResponse,
} from "@/shared/allowlist";
import type { AllowlistRefusal, AllowlistVerdict } from "@/shared/allowlist";

/** Configured Allowlist endpoint URL and bearer secret. */
export type AllowlistEndpoint = { url: string; secret: string };

/** Pending Allowlist check payload returned from a mutation so an action can query the Organisation's Allowlist endpoint outside the database transaction. */
export type AllowlistCheckNeeded = {
  kind: "allowlist-check";
  orgId: Id<"organizations">;
  verificationCodeId: Id<"verificationCodes">;
  email: string;
  endpoint: AllowlistEndpoint;
  revision: number;
  refusal: { message: string; linkUrl: string | null };
};

/** Loads the Organisation's Allowlist configuration record, or `null` when none exists. */
export async function findAllowlist(
  ctx: QueryCtx | MutationCtx,
  orgId: Id<"organizations">,
): Promise<Doc<"allowlists"> | null> {
  return await ctx.db
    .query("allowlists")
    .withIndex("by_org", (q) => q.eq("orgId", orgId))
    .unique();
}

/** Extracts the Allowlist endpoint URL and secret when both are non-empty, returning `null` otherwise. */
export function allowlistEndpoint(allowlist: Doc<"allowlists"> | null): AllowlistEndpoint | null {
  return allowlist?.url && allowlist.secret
    ? { url: allowlist.url, secret: allowlist.secret }
    : null;
}

const ERROR_RECORD_INTERVAL_MS = 60_000;
const FAILURE_NOTIFICATION_INTERVAL_MS = 60 * 60_000;

function isRecentDuplicate(allowlist: Doc<"allowlists">, error: string | null, now: number) {
  if (error === null) return allowlist.lastError === undefined;

  return (
    allowlist.lastError === error &&
    allowlist.lastErrorAt !== undefined &&
    now - allowlist.lastErrorAt < ERROR_RECORD_INTERVAL_MS
  );
}

/** Records or clears the latest Allowlist test error for an Organisation, deduplicating identical errors within 60 seconds. */
export async function recordAllowlistTestResult(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  error: string | null,
): Promise<void> {
  const allowlist = await findAllowlist(ctx, orgId);
  const now = Date.now();

  if (!allowlist || isRecentDuplicate(allowlist, error, now)) return;

  await ctx.db.patch(
    "allowlists",
    allowlist._id,
    error === null
      ? { lastError: undefined, lastErrorAt: undefined, failureNotifiedAt: undefined }
      : { lastError: error, lastErrorAt: now },
  );
}

/** Records an Allowlist runtime check failure and schedules an `allowlist.check_failed` Notification at most once per hour. */
export async function recordAllowlistCheckFailure(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  error: string,
): Promise<void> {
  const allowlist = await findAllowlist(ctx, orgId);
  const now = Date.now();

  if (!allowlist) return;

  const cooledDown =
    allowlist.failureNotifiedAt === undefined ||
    now - allowlist.failureNotifiedAt >= FAILURE_NOTIFICATION_INTERVAL_MS;

  if (cooledDown) {
    const scheduled = await scheduleEventNotification(ctx, {
      orgId,
      kind: "allowlist.check_failed",
      error,
      url: allowlistSettingsUrl(),
    });

    if (scheduled > 0) {
      await ctx.db.patch("allowlists", allowlist._id, {
        lastError: error,
        lastErrorAt: now,
        failureNotifiedAt: now,
      });

      return;
    }
  }

  if (isRecentDuplicate(allowlist, error, now)) return;

  await ctx.db.patch("allowlists", allowlist._id, { lastError: error, lastErrorAt: now });
}

/** Evaluates whether an allowlist-only Event allows a verified email at `checkedRevision`, returning `null` to proceed, `AllowlistCheckNeeded` to query the endpoint, or an `AllowlistRefusal`. */
export async function allowlistGate(
  ctx: MutationCtx,
  event: Doc<"events">,
  email: string,
  verificationCodeId: Id<"verificationCodes">,
  checkedRevision: number | null,
): Promise<AllowlistCheckNeeded | AllowlistRefusal | null> {
  if (!event.allowlistOnly) return null;

  const allowlist = await findAllowlist(ctx, event.orgId);
  const endpoint = allowlistEndpoint(allowlist);

  if (!allowlist || !endpoint) {
    await recordAllowlistCheckFailure(
      ctx,
      event.orgId,
      "The allowlist URL or secret isn't saved. Save both so registrations can be checked.",
    );

    return { kind: "allowlist-unavailable" };
  }

  if (checkedRevision === allowlist.revision) return null;

  if (checkedRevision !== null) return { kind: "allowlist-unavailable" };

  return {
    kind: "allowlist-check",
    orgId: event.orgId,
    verificationCodeId,
    email,
    endpoint,
    revision: allowlist.revision,
    refusal: {
      message: allowlist.refusalMessage || DEFAULT_ALLOWLIST_REFUSAL_MESSAGE,
      linkUrl: allowlist.refusalLinkUrl ?? null,
    },
  };
}

/** Posts an email to the Organisation's Allowlist endpoint with bearer auth and a bounded timeout, returning the parsed `AllowlistVerdict`. */
export async function requestAllowlist(
  endpoint: AllowlistEndpoint,
  email: string,
): Promise<AllowlistVerdict> {
  const signal = AbortSignal.timeout(ALLOWLIST_TIMEOUT_MS);

  try {
    const response = await fetch(endpoint.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${endpoint.secret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email }),
      redirect: "manual",
      signal,
    });

    return allowlistVerdictFromResponse(response.status, await response.text());
  } catch {
    return { kind: "error", error: signal.aborted ? "timed out" : "couldn't connect" };
  }
}

function isCheckNeeded(result: { kind: string }): result is AllowlistCheckNeeded {
  return result.kind === "allowlist-check";
}

/** Runs a two-phase action flow that checks `run(null)`, queries the Allowlist endpoint if `AllowlistCheckNeeded` is returned, and retries `run` with the verified Allowlist revision. */
export async function runWithAllowlist<Result extends { kind: string }>(
  ctx: ActionCtx,
  run: (allowlistRevision: number | null) => Promise<Result | AllowlistCheckNeeded>,
): Promise<Result | AllowlistRefusal> {
  const first = await run(null);

  if (!isCheckNeeded(first)) return first;

  const verdict = await requestAllowlist(first.endpoint, first.email);

  if (verdict.kind === "error") {
    await ctx.runMutation(internal.allowlist.recordCheckFailure, {
      orgId: first.orgId,
      error: verdict.error,
    });

    return { kind: "allowlist-unavailable" };
  }

  if (verdict.kind === "not-allowed") {
    await ctx.runMutation(internal.verificationCodes.spendAttempt, {
      verificationCodeId: first.verificationCodeId,
    });

    return { kind: "not-allowlisted", email: first.email, ...first.refusal };
  }

  const second = await run(first.revision);

  return isCheckNeeded(second) ? { kind: "allowlist-unavailable" } : second;
}
