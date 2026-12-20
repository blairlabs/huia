import { DAY, HOUR, MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import type { Infer } from "convex/values";
import { Data, Result } from "effect";
import { components } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import {
  VERIFICATION_CODE_MAX_FAILED_ATTEMPTS,
  VERIFICATION_CODE_REJECTION_MESSAGES,
  VERIFICATION_CODE_TTL_MS,
  newVerificationCode,
  newVerificationRequest,
} from "@/shared/verification-code";
import type { VerificationCodeRejection } from "@/shared/verification-code";
import type { verificationCodeOutcomeValidator } from "@/convex/tables/verification";

const verificationCodeEmails = new RateLimiter(components.rateLimiter, {
  verificationCodeRequester: { kind: "token bucket", rate: 180, period: HOUR, capacity: 60 },
  verificationCodeEmailCooldown: { kind: "token bucket", rate: 1, period: MINUTE, capacity: 1 },
  verificationCodeEmailDaily: { kind: "token bucket", rate: 5, period: DAY, capacity: 5 },
  verificationCodeEmailRecipient: { kind: "token bucket", rate: 20, period: DAY, capacity: 20 },
  verificationCodeEmailDeployment: {
    kind: "token bucket",
    rate: 600,
    period: HOUR,
    capacity: 200,
  },
});

/** Event, email address, and 6-digit code identifying a Verification code check. */
export type VerificationCodeTarget = {
  eventId: Id<"events">;
  email: string;
  code: string;
};

/** Verification code check input pairing `VerificationCodeTarget` with the opaque request token. */
export type VerificationCodeAttempt = VerificationCodeTarget & { request: string };

/** Rejection result returned when a Verification code check or attempt spend fails. */
export type VerificationCodeRejected = { kind: "code-rejected"; message: string };

/** What a consumed Verification code was used for, by flow. */
export type VerificationCodeOutcome = Infer<typeof verificationCodeOutcomeValidator>;

type VerificationCodeFlow = VerificationCodeOutcome["flow"];

/** Result of checking a Verification code: the unused record ID, the outcome of its earlier use, or a `VerificationCodeRejected` message. */
export type VerificationCodeCheck =
  | { kind: "verified"; verificationCodeId: Id<"verificationCodes"> }
  | {
      kind: "replayed";
      verificationCodeId: Id<"verificationCodes">;
      outcome: VerificationCodeOutcome;
    }
  | VerificationCodeRejected;

/** Result of checking a Verification code for one flow, replaying only an outcome that flow recorded. */
export type VerificationCodeFlowCheck<Flow extends VerificationCodeFlow> =
  | { kind: "verified"; verificationCodeId: Id<"verificationCodes"> }
  | { kind: "replayed"; outcome: Extract<VerificationCodeOutcome, { flow: Flow }> }
  | VerificationCodeRejected;

/** Compute the SHA-256 hex digest binding an Event ID, email address, and Verification code. */
export async function hashVerificationCode({ eventId, email, code }: VerificationCodeTarget) {
  return await sha256Hex(`${eventId}:${email}:${code}`);
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));

  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Compute the SHA-256 hex digest of an opaque verification request token for indexed lookup. */
export async function hashVerificationRequest(request: string): Promise<string> {
  return await sha256Hex(request);
}

function rejected(reason: VerificationCodeRejection): VerificationCodeRejected {
  return { kind: "code-rejected", message: VERIFICATION_CODE_REJECTION_MESSAGES[reason] };
}

/** Refusal for a used Verification code whose replay no longer matches its first use, prompting a new code. */
export function usedVerificationCodeRejected(): VerificationCodeRejected {
  return rejected("no-code");
}

/** Failure returned when a Verification code email rate limit is exhausted for the requester, the email address, or the deployment. */
export class VerificationCodeRateLimitedError extends Data.TaggedError(
  "VerificationCodeRateLimitedError",
)<{
  readonly operation: "issueVerificationCode";
  readonly reason:
    | "RequesterExhausted"
    | "EmailCooldown"
    | "EmailDailyExhausted"
    | "RecipientDailyExhausted"
    | "DeploymentExhausted";
  readonly eventId: Id<"events">;
  readonly retryAfterMs: number;
  readonly message: string;
}> {}

type VerificationCodeIssueTarget = { eventId: Id<"events">; email: string; requester: string };

function rateLimited(
  target: VerificationCodeIssueTarget,
  reason: VerificationCodeRateLimitedError["reason"],
  retryAfterMs: number,
): Result.Result<never, VerificationCodeRateLimitedError> {
  return Result.fail(
    new VerificationCodeRateLimitedError({
      operation: "issueVerificationCode",
      reason,
      eventId: target.eventId,
      retryAfterMs,
      message: `The Verification code was not issued because the ${reason} rate limit is exhausted (retry after ${retryAfterMs} ms).`,
    }),
  );
}

async function limitVerificationCodeEmails(
  ctx: MutationCtx,
  target: VerificationCodeIssueTarget,
): Promise<Result.Result<void, VerificationCodeRateLimitedError>> {
  const { email, requester } = target;

  const fromRequester = await verificationCodeEmails.limit(ctx, "verificationCodeRequester", {
    key: requester,
  });

  if (!fromRequester.ok) {
    return rateLimited(target, "RequesterExhausted", fromRequester.retryAfter);
  }

  const requesterForEmail = `${requester}|${email}`;

  const cooldown = await verificationCodeEmails.limit(ctx, "verificationCodeEmailCooldown", {
    key: requesterForEmail,
  });

  if (!cooldown.ok) {
    return rateLimited(target, "EmailCooldown", cooldown.retryAfter);
  }

  const daily = await verificationCodeEmails.limit(ctx, "verificationCodeEmailDaily", {
    key: requesterForEmail,
  });

  if (!daily.ok) {
    return rateLimited(target, "EmailDailyExhausted", daily.retryAfter);
  }

  const recipient = await verificationCodeEmails.limit(ctx, "verificationCodeEmailRecipient", {
    key: email,
  });

  if (!recipient.ok) {
    return rateLimited(target, "RecipientDailyExhausted", recipient.retryAfter);
  }

  const deployment = await verificationCodeEmails.limit(ctx, "verificationCodeEmailDeployment");

  if (!deployment.ok) {
    return rateLimited(target, "DeploymentExhausted", deployment.retryAfter);
  }

  return Result.void;
}

/**
 * Enforce rate limits and insert a new single-use Verification code record, returning the ID, plaintext code, and request token.
 *
 * @returns `VerificationCodeRateLimitedError` when a requester, email, or deployment limit is exhausted. Tokens consumed by earlier limits stay consumed unless the caller aborts the transaction.
 */
export async function issueVerificationCode(
  ctx: MutationCtx,
  target: VerificationCodeIssueTarget,
): Promise<
  Result.Result<
    {
      verificationCodeId: Id<"verificationCodes">;
      code: string;
      verificationRequest: string;
    },
    VerificationCodeRateLimitedError
  >
> {
  const limited = await limitVerificationCodeEmails(ctx, target);

  if (Result.isFailure(limited)) return Result.fail(limited.failure);

  const code = newVerificationCode();
  const verificationRequest = newVerificationRequest();

  const verificationCodeId = await ctx.db.insert("verificationCodes", {
    eventId: target.eventId,
    email: target.email,
    requestHash: await hashVerificationRequest(verificationRequest),
    codeHash: await hashVerificationCode({ ...target, code }),
    failedAttempts: 0,
    expiresAt: Date.now() + VERIFICATION_CODE_TTL_MS,
  });

  return Result.succeed({ verificationCodeId, code, verificationRequest });
}

/** Verify a submitted Verification code against its stored request hash, expiry, and attempt limit, incrementing `failedAttempts` on mismatch; a correct used code returns the outcome of its first use. */
export async function checkVerificationCode(
  ctx: MutationCtx,
  attempt: VerificationCodeAttempt,
): Promise<VerificationCodeCheck> {
  const requestHash = await hashVerificationRequest(attempt.request);

  const stored = await ctx.db
    .query("verificationCodes")
    .withIndex("by_request_hash", (q) => q.eq("requestHash", requestHash))
    .unique();

  if (!stored || stored.eventId !== attempt.eventId || stored.email !== attempt.email) {
    return rejected("no-code");
  }

  if (Date.now() > stored.expiresAt) return rejected("expired");

  if (stored.failedAttempts >= VERIFICATION_CODE_MAX_FAILED_ATTEMPTS) return rejected("locked-out");

  if ((await hashVerificationCode(attempt)) !== stored.codeHash) {
    return rejected((await recordFailedAttempt(ctx, stored)) ? "locked-out" : "wrong-code");
  }

  return stored.consumed
    ? { kind: "replayed", verificationCodeId: stored._id, outcome: stored.consumed.outcome }
    : { kind: "verified", verificationCodeId: stored._id };
}

function isOutcomeFor<Flow extends VerificationCodeFlow>(
  outcome: VerificationCodeOutcome,
  flow: Flow,
): outcome is Extract<VerificationCodeOutcome, { flow: Flow }> {
  return outcome.flow === flow;
}

/** Check a Verification code for `flow`, refusing a code already used by another flow. */
export async function checkVerificationCodeFor<Flow extends VerificationCodeFlow>(
  ctx: MutationCtx,
  attempt: VerificationCodeAttempt,
  flow: Flow,
): Promise<VerificationCodeFlowCheck<Flow>> {
  const check = await checkVerificationCode(ctx, attempt);

  if (check.kind !== "replayed") return check;

  return isOutcomeFor(check.outcome, flow)
    ? { kind: "replayed", outcome: check.outcome }
    : usedVerificationCodeRejected();
}

async function recordFailedAttempt(
  ctx: MutationCtx,
  stored: Doc<"verificationCodes">,
): Promise<boolean> {
  const failedAttempts = stored.failedAttempts + 1;
  await ctx.db.patch("verificationCodes", stored._id, { failedAttempts });

  return failedAttempts >= VERIFICATION_CODE_MAX_FAILED_ATTEMPTS;
}

/** Consume one attempt against an active Verification code (for example after an Allowlist or Discount Code rejection), returning a rejection if missing, already used, or now locked out. */
export async function spendVerificationAttempt(
  ctx: MutationCtx,
  verificationCodeId: Id<"verificationCodes">,
): Promise<VerificationCodeRejected | null> {
  const stored = await ctx.db.get("verificationCodes", verificationCodeId);

  if (!stored || stored.consumed) return rejected("no-code");

  return (await recordFailedAttempt(ctx, stored)) ? rejected("locked-out") : null;
}

/** Record what a Verification code was used for, so it cannot start another submission and a replay returns `outcome`. */
export async function consumeVerificationCode(
  ctx: MutationCtx,
  verificationCodeId: Id<"verificationCodes">,
  outcome: VerificationCodeOutcome,
): Promise<void> {
  await ctx.db.patch("verificationCodes", verificationCodeId, {
    consumed: { at: Date.now(), outcome },
  });
}
