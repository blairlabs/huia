import { Resend, type EmailId, type EmailStatus } from "@convex-dev/resend";
import { components, internal } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { env } from "@/convex/_generated/server";
import type { ActionCtx, MutationCtx, QueryCtx } from "@/convex/_generated/server";
import { emailIdempotencyKey, type EmailSendSeed } from "@/convex/lib/emailSendSeed";
import { isLocalDeployment } from "@/convex/lib/localMode";
import type { EmailSuppressionReason } from "@/shared/email-suppression";

const resend: Resend = new Resend(components.resend, {
  testMode: false,
  onEmailEvent: internal.communications.campaignDispatch.handleEmailEvent,
});

export async function getEmailStatus(
  ctx: QueryCtx | MutationCtx | ActionCtx,
  emailId: EmailId,
): Promise<EmailStatus | null> {
  return await resend.status(ctx, emailId);
}

const EMAIL_ALREADY_SENT = "Email has already been sent";

export function isEmailAlreadySentError(error: Error): boolean {
  return error.message.includes(EMAIL_ALREADY_SENT);
}

export async function cancelEmail(ctx: MutationCtx | ActionCtx, emailId: EmailId): Promise<void> {
  await resend.cancelEmail(ctx, emailId);
}

export async function handleResendEventWebhook(
  ctx: MutationCtx | ActionCtx,
  request: Request,
): Promise<Response> {
  return await resend.handleResendEventWebhook(ctx, request);
}

type EmailTransport = "resend" | "devOutbox";

function emailTransport(): EmailTransport | null {
  if (env.RESEND_API_KEY) return "resend";

  if (isLocalDeployment()) return "devOutbox";

  return null;
}

export function isEmailConfigured(): boolean {
  return emailTransport() !== null;
}

export function getEmailFromAddress(): string {
  return env.EMAIL_FROM ?? "tickets@events.local";
}

export function formatRecipient(name: string | undefined, address: string): string {
  const displayName = name?.replaceAll(/[\p{Cc}\p{Cf}]/gu, " ").trim();

  if (!displayName) return address;

  return `"${displayName.replaceAll(/[\\"]/g, String.raw`\$&`)}" <${address}>`;
}

export type OutgoingEmail = {
  to: string;
  toName?: string;
  replyTo: string | null;
  subject: string;
  html: string;
  seed: EmailSendSeed;
};

export type EmailHandle = { resendEmailId: EmailId } | { devOutboxId: Id<"devOutbox"> };

export type SendEmailResult = EmailHandle | { suppressed: EmailSuppressionReason };

export async function sendEmail(
  ctx: MutationCtx | ActionCtx,
  email: OutgoingEmail,
): Promise<SendEmailResult> {
  const from = getEmailFromAddress();
  const transport = emailTransport();
  const idempotencyKey = emailIdempotencyKey(email.seed);
  const recipient = formatRecipient(email.toName, email.to);

  const suppression: Doc<"emailSuppressions"> | null = await ctx.runQuery(
    internal.lib.emailSuppressions.find,
    { recipient: email.to },
  );

  if (suppression) return { suppressed: suppression.reason };

  switch (transport) {
    case "resend":
      return {
        resendEmailId: await resend.sendEmail(ctx, {
          from,
          to: recipient,
          replyTo: email.replyTo ? [email.replyTo] : undefined,
          subject: email.subject,
          html: email.html,
          idempotencyKey,
        }),
      };
    case "devOutbox":
      return {
        devOutboxId: await ctx.runMutation(internal.dev.outbox.capture, {
          from,
          to: recipient,
          replyTo: email.replyTo ?? undefined,
          subject: email.subject,
          html: email.html,
          idempotencyKey,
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
