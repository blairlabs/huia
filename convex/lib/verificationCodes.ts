import { DAY, HOUR, MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import { ConvexError, type Infer, v } from "convex/values";
import { components } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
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
  verificationCodeRequester: { kind: "token bucket", rate: 60, period: HOUR, capacity: 20 },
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

export const requesterValidator = v.object({ address: v.string(), network: v.string() });

export type Requester = Infer<typeof requesterValidator>;

export type VerificationCodeTarget = {
  eventId: Id<"events">;
  email: string;
  code: string;
};

export type VerificationCodeAttempt = VerificationCodeTarget & { request: string };

export type VerificationCodeRejected = { kind: "code-rejected"; message: string };

export type VerificationCodeCheck =
  | { kind: "verified"; verificationCodeId: Id<"verificationCodes"> }
  | VerificationCodeRejected;

export async function hashVerificationCode({ eventId, email, code }: VerificationCodeTarget) {
  return await sha256Hex(`${eventId}:${email}:${code}`);
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));

  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function hashVerificationRequest(request: string): Promise<string> {
  return await sha256Hex(request);
}

function rejected(reason: VerificationCodeRejection): VerificationCodeCheck {
  return { kind: "code-rejected", message: VERIFICATION_CODE_REJECTION_MESSAGES[reason] };
}

function secondsUntil(retryAfterMs: number): string {
  const seconds = Math.max(1, Math.ceil(retryAfterMs / 1000));

  return seconds === 1 ? "1 second" : `${seconds} seconds`;
}

async function limitVerificationCodeEmails(
  ctx: MutationCtx,
  { email, requester }: { email: string; requester: Requester },
): Promise<void> {
  const fromRequester = await verificationCodeEmails.limit(ctx, "verificationCodeRequester", {
    key: requester.address,
  });

  if (!fromRequester.ok) {
    throw new ConvexError(
      `Too many codes were requested from your network. Wait ${secondsUntil(fromRequester.retryAfter)} and try again.`,
    );
  }

  const requesterForEmail = `${requester.network}|${email}`;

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

export async function issueVerificationCode(
  ctx: MutationCtx,
  target: { eventId: Id<"events">; email: string; requester: Requester },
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

  const failedAttempts = stored.failedAttempts + 1;
  await ctx.db.patch("verificationCodes", stored._id, { failedAttempts });

  return rejected(
    failedAttempts >= VERIFICATION_CODE_MAX_FAILED_ATTEMPTS ? "locked-out" : "wrong-code",
  );
}

export async function consumeVerificationCode(
  ctx: MutationCtx,
  verificationCodeId: Id<"verificationCodes">,
): Promise<void> {
  await ctx.db.delete("verificationCodes", verificationCodeId);
}
