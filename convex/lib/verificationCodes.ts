import { DAY, HOUR, MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import { ConvexError } from "convex/values";
import { components } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import {
  VERIFICATION_CODE_MAX_FAILED_ATTEMPTS,
  VERIFICATION_CODE_REJECTION_MESSAGES,
  VERIFICATION_CODE_TTL_MS,
  newVerificationCode,
  newVerificationRequest,
  type VerificationCodeRejection,
} from "@/shared/verification-code";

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

/** Result of checking a Verification code: either the verified record ID or a `VerificationCodeRejected` message. */
export type VerificationCodeCheck =
  | { kind: "verified"; verificationCodeId: Id<"verificationCodes"> }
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

function secondsUntil(retryAfterMs: number): string {
  const seconds = Math.max(1, Math.ceil(retryAfterMs / 1000));

  return seconds === 1 ? "1 second" : `${seconds} seconds`;
}

async function limitVerificationCodeEmails(
  ctx: MutationCtx,
  { email, requester }: { email: string; requester: string },
): Promise<void> {
  const fromRequester = await verificationCodeEmails.limit(ctx, "verificationCodeRequester", {
    key: requester,
  });

  if (!fromRequester.ok) {
    throw new ConvexError(
      `Too many codes were requested from your network. Wait ${secondsUntil(fromRequester.retryAfter)} and try again.`,
    );
  }

  const requesterForEmail = `${requester}|${email}`;

  const cooldown = await verificationCodeEmails.limit(ctx, "verificationCodeEmailCooldown", {
    key: requesterForEmail,
  });

  if (!cooldown.ok) {
    throw new ConvexError(
      `Wait ${secondsUntil(cooldown.retryAfter)} before requesting another code`,
    );
  }

  const daily = await verificationCodeEmails.limit(ctx, "verificationCodeEmailDaily", {
    key: requesterForEmail,
  });

  const recipient = daily.ok
    ? await verificationCodeEmails.limit(ctx, "verificationCodeEmailRecipient", { key: email })
    : daily;

  if (!recipient.ok) {
    throw new ConvexError("Too many codes were sent to this email today. Try again tomorrow.");
  }

  const deployment = await verificationCodeEmails.limit(ctx, "verificationCodeEmailDeployment");

  if (!deployment.ok) {
    throw new ConvexError("Too many codes are being sent right now. Try again in a few minutes.");
  }
}

/** Enforce rate limits and insert a new single-use Verification code record, returning the ID, plaintext code, and request token. */
export async function issueVerificationCode(
  ctx: MutationCtx,
  target: { eventId: Id<"events">; email: string; requester: string },
): Promise<{
  verificationCodeId: Id<"verificationCodes">;
  code: string;
  verificationRequest: string;
}> {
  await limitVerificationCodeEmails(ctx, target);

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

  return { verificationCodeId, code, verificationRequest };
}

/** Verify a submitted Verification code against its stored request hash, expiry, and attempt limit, incrementing `failedAttempts` on mismatch. */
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

  if ((await hashVerificationCode(attempt)) === stored.codeHash) {
    return { kind: "verified", verificationCodeId: stored._id };
  }

  return rejected((await recordFailedAttempt(ctx, stored)) ? "locked-out" : "wrong-code");
}

async function recordFailedAttempt(
  ctx: MutationCtx,
  stored: Doc<"verificationCodes">,
): Promise<boolean> {
  const failedAttempts = stored.failedAttempts + 1;
  await ctx.db.patch("verificationCodes", stored._id, { failedAttempts });

  return failedAttempts >= VERIFICATION_CODE_MAX_FAILED_ATTEMPTS;
}

/** Consume one attempt against an active Verification code (for example after an Allowlist or Discount Code rejection), returning a rejection if missing or now locked out. */
export async function spendVerificationAttempt(
  ctx: MutationCtx,
  verificationCodeId: Id<"verificationCodes">,
): Promise<VerificationCodeRejected | null> {
  const stored = await ctx.db.get("verificationCodes", verificationCodeId);

  if (!stored) return rejected("no-code");

  return (await recordFailedAttempt(ctx, stored)) ? rejected("locked-out") : null;
}

/** Delete a Verification code record so a single-use code cannot be verified again. */
export async function consumeVerificationCode(
  ctx: MutationCtx,
  verificationCodeId: Id<"verificationCodes">,
): Promise<void> {
  await ctx.db.delete("verificationCodes", verificationCodeId);
}
