import { Resend, type EmailId, type EmailStatus } from "@convex-dev/resend";
import { components, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { env } from "../_generated/server";
import type { ActionCtx, MutationCtx, QueryCtx } from "../_generated/server";
import { isLocalDeployment } from "./localMode";

// The Resend component queues, batches, rate-limits and retries sends, and
// dedupes on `idempotencyKey`. Resend webhook events (routed in http.ts) drive
// `onEmailEvent`, which records delivery outcomes on campaign deliveries.
// The client stays private: everything goes through the functions below, so no
// caller can bypass the dev outbox or send without an idempotency key.
const resend: Resend = new Resend(components.resend, {
  testMode: false,
  onEmailEvent: internal.communicationsDispatch.handleEmailEvent,
});

/** Delivery outcome for an email sent through the Resend component. */
export async function getEmailStatus(
  ctx: QueryCtx | MutationCtx | ActionCtx,
  emailId: EmailId,
): Promise<EmailStatus | null> {
  return await resend.status(ctx, emailId);
}

/** Drop a queued email the component has not sent yet. */
export async function cancelEmail(ctx: MutationCtx | ActionCtx, emailId: EmailId): Promise<void> {
  await resend.cancelEmail(ctx, emailId);
}

/** Verify and route a Resend delivery webhook. */
export async function handleResendEventWebhook(
  ctx: MutationCtx | ActionCtx,
  request: Request,
): Promise<Response> {
  return await resend.handleResendEventWebhook(ctx, request);
}

/**
 * Where outgoing email goes. With RESEND_API_KEY set, through the Resend
 * component. Without it, on a local Convex backend, into the dev outbox
 * (convex/devOutbox.ts, read at /dev/mailbox). Otherwise nowhere.
 */
type EmailTransport = "resend" | "devOutbox";

function emailTransport(): EmailTransport | null {
  if (env.RESEND_API_KEY) return "resend";

  if (isLocalDeployment()) return "devOutbox";

  return null;
}

/** False (with a warning) when email has nowhere to go; callers skip sending. */
export function isEmailConfigured(): boolean {
  if (emailTransport() !== null) return true;
  console.warn("RESEND_API_KEY not set; skipping email");

  return false;
}

export function getEmailFromAddress(): string {
  return env.EMAIL_FROM ?? "tickets@events.local";
}

export type OutgoingEmail = {
  to: string;
  replyTo: string | null;
  subject: string;
  html: string;
  /** Dedupes the send: a repeat with the same key returns the first email. */
  idempotencyKey: string;
};

/**
 * Identifies a sent email for delivery tracking. Spread it onto the record
 * that tracks the email; events for it arrive through
 * `communicationsDispatch.recordEmailEvent`.
 */
export type SentEmail = { resendEmailId: EmailId } | { devOutboxId: Id<"devOutbox"> };

/**
 * The single send path for all email. Queues `email` with the Resend
 * component, or captures it in the dev outbox on a local backend without
 * RESEND_API_KEY. Check `isEmailConfigured()` first: this throws when email
 * has nowhere to go.
 */
export async function sendEmail(
  ctx: MutationCtx | ActionCtx,
  email: OutgoingEmail,
): Promise<SentEmail> {
  const from = getEmailFromAddress();
  const transport = emailTransport();

  switch (transport) {
    case "resend":
      return {
        resendEmailId: await resend.sendEmail(ctx, {
          from,
          to: email.to,
          replyTo: email.replyTo ? [email.replyTo] : undefined,
          subject: email.subject,
          html: email.html,
          idempotencyKey: email.idempotencyKey,
        }),
      };
    case "devOutbox":
      return {
        devOutboxId: await ctx.runMutation(internal.devOutbox.capture, {
          from,
          to: email.to,
          replyTo: email.replyTo ?? undefined,
          subject: email.subject,
          html: email.html,
          idempotencyKey: email.idempotencyKey,
        }),
      };
    case null:
      throw new Error("Email delivery is not configured");
    default: {
      const unknown: never = transport;
      throw new Error(`Unknown email transport: ${String(unknown)}`);
    }
  }
}
