"use node";

import { Resend } from "resend";
import type { GenericActionCtx } from "convex/server";
import type { DataModel } from "../_generated/dataModel";

export const EMAIL_MAX_ATTEMPTS = 3;

export function emailBackoffMs(attempt: number): number {
  return (attempt + 1) * 60_000;
}

export type ResendEmailPayload = {
  from: string;
  to: string;
  subject: string;
  html: string;
  replyTo?: string;
  idempotencyKey?: string;
};

export function getResendClient(): Resend | null {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.warn("RESEND_API_KEY not set; skipping email");
    return null;
  }
  return new Resend(apiKey);
}

export function getEmailFromAddress(): string {
  return process.env.EMAIL_FROM ?? "tickets@events.local";
}

export async function sendResendEmail(resend: Resend, email: ResendEmailPayload): Promise<void> {
  const result = await resend.emails.send(
    {
      from: email.from,
      to: email.to,
      subject: email.subject,
      html: email.html,
      replyTo: email.replyTo,
    },
    email.idempotencyKey ? { idempotencyKey: email.idempotencyKey } : undefined,
  );
  if (result.error) throw new Error(result.error.message);
}

type ActionSchedulerCtx = Pick<GenericActionCtx<DataModel>, "scheduler">;

export async function sendEmailWithRetry(options: {
  ctx: ActionSchedulerCtx;
  attempt?: number;
  maxAttempts?: number;
  backoffMs?: (attempt: number) => number;
  label: string;
  logContext?: Record<string, unknown>;
  onRetry: (nextAttempt: number, delayMs: number) => Promise<unknown>;
  send: () => Promise<void>;
}): Promise<void> {
  const {
    attempt = 0,
    maxAttempts = EMAIL_MAX_ATTEMPTS,
    backoffMs = emailBackoffMs,
    label,
    logContext,
    onRetry,
    send,
  } = options;

  try {
    await send();
  } catch (err) {
    console.error(`${label} failed`, { attempt, ...logContext, err });
    if (attempt + 1 < maxAttempts) {
      const nextAttempt = attempt + 1;
      await onRetry(nextAttempt, backoffMs(attempt));
    }
  }
}
