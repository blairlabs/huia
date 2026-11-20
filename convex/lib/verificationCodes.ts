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
  type VerificationCodeRejection,
} from "@/shared/verification-code";

const verificationCodeEmails = new RateLimiter(components.rateLimiter, {
  verificationCodeEmailCooldown: { kind: "token bucket", rate: 1, period: MINUTE, capacity: 1 },
  verificationCodeEmailDaily: { kind: "token bucket", rate: 10, period: DAY, capacity: 10 },
  verificationCodeEmailDeployment: {
    kind: "token bucket",
    rate: 600,
    period: HOUR,
    capacity: 200,
  },
});

export type VerificationCodeTarget = {
  eventId: Id<"events">;
  email: string;
  code: string;
};

export type VerificationCodeRejected = { kind: "code-rejected"; message: string };

export type VerificationCodeCheck =
  | { kind: "verified"; verificationCodeId: Id<"verificationCodes"> }
  | VerificationCodeRejected;

export async function hashVerificationCode({ eventId, email, code }: VerificationCodeTarget) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`${eventId}:${email}:${code}`),
  );

  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function rejected(reason: VerificationCodeRejection): VerificationCodeRejected {
  return { kind: "code-rejected", message: VERIFICATION_CODE_REJECTION_MESSAGES[reason] };
}

function secondsUntil(retryAfterMs: number): string {
  const seconds = Math.max(1, Math.ceil(retryAfterMs / 1000));

  return seconds === 1 ? "1 second" : `${seconds} seconds`;
}

async function limitVerificationCodeEmails(ctx: MutationCtx, email: string): Promise<void> {
  const cooldown = await verificationCodeEmails.limit(ctx, "verificationCodeEmailCooldown", {
    key: email,
  });

  if (!cooldown.ok) {
    throw new ConvexError(
      `Wait ${secondsUntil(cooldown.retryAfter)} before requesting another code`,
    );
  }

  const daily = await verificationCodeEmails.limit(ctx, "verificationCodeEmailDaily", {
    key: email,
  });

  if (!daily.ok) {
    throw new ConvexError("Too many codes were sent to this email today. Try again tomorrow.");
  }

  const deployment = await verificationCodeEmails.limit(ctx, "verificationCodeEmailDeployment");

  if (!deployment.ok) {
    throw new ConvexError("Too many codes are being sent right now. Try again in a few minutes.");
  }
}

export async function issueVerificationCode(
  ctx: MutationCtx,
  target: Omit<VerificationCodeTarget, "code">,
): Promise<{ verificationCodeId: Id<"verificationCodes">; code: string }> {
  await limitVerificationCodeEmails(ctx, target.email);

  const previous = await ctx.db
    .query("verificationCodes")
    .withIndex("by_event_and_email", (q) =>
      q.eq("eventId", target.eventId).eq("email", target.email),
    )
    .unique();

  if (previous) await ctx.db.delete("verificationCodes", previous._id);

  const code = newVerificationCode();

  const verificationCodeId = await ctx.db.insert("verificationCodes", {
    eventId: target.eventId,
    email: target.email,
    codeHash: await hashVerificationCode({ ...target, code }),
    failedAttempts: 0,
    expiresAt: Date.now() + VERIFICATION_CODE_TTL_MS,
  });

  return { verificationCodeId, code };
}

export async function checkVerificationCode(
  ctx: MutationCtx,
  target: VerificationCodeTarget,
): Promise<VerificationCodeCheck> {
  const stored = await ctx.db
    .query("verificationCodes")
    .withIndex("by_event_and_email", (q) =>
      q.eq("eventId", target.eventId).eq("email", target.email),
    )
    .unique();

  if (!stored) return rejected("no-code");

  if (Date.now() > stored.expiresAt) return rejected("expired");

  if (stored.failedAttempts >= VERIFICATION_CODE_MAX_FAILED_ATTEMPTS) return rejected("locked-out");

  if ((await hashVerificationCode(target)) === stored.codeHash) {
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

export async function spendVerificationAttempt(
  ctx: MutationCtx,
  verificationCodeId: Id<"verificationCodes">,
): Promise<VerificationCodeRejected | null> {
  const stored = await ctx.db.get("verificationCodes", verificationCodeId);

  if (!stored) return rejected("no-code");

  return (await recordFailedAttempt(ctx, stored)) ? rejected("locked-out") : null;
}

export async function consumeVerificationCode(
  ctx: MutationCtx,
  verificationCodeId: Id<"verificationCodes">,
): Promise<void> {
  await ctx.db.delete("verificationCodes", verificationCodeId);
}
