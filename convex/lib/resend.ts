import { Resend, type EmailId, type EmailStatus } from "@convex-dev/resend";
import { z } from "zod";
import { components, internal } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { env } from "@/convex/_generated/server";
import type { ActionCtx, MutationCtx, QueryCtx } from "@/convex/_generated/server";
import type { EmailAttachment } from "@/convex/lib/emailAttachment";
import { emailIdempotencyKey, type EmailSendSeed } from "@/convex/lib/emailSendSeed";
import { isLocalDeployment } from "@/convex/lib/localMode";
import type { EmailHandoff } from "@/shared/confirmation-email";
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

function formatRecipient(name: string | undefined, address: string): string {
  const displayName = name?.replaceAll(/\p{Cc}/gu, " ").trim();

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

export type SendEmailWithAttachmentsResult =
  | (EmailHandle & { handoff: EmailHandoff })
  | { suppressed: EmailSuppressionReason };

type PreparedEmail = {
  transport: EmailTransport;
  from: string;
  recipient: string;
  idempotencyKey: string;
};

async function prepareEmail(
  ctx: MutationCtx | ActionCtx,
  email: OutgoingEmail,
): Promise<PreparedEmail | { suppressed: EmailSuppressionReason }> {
  const suppression: Doc<"emailSuppressions"> | null = await ctx.runQuery(
    internal.lib.emailSuppressions.find,
    { recipient: email.to },
  );

  if (suppression) return { suppressed: suppression.reason };

  const transport = emailTransport();

  if (transport === null) throw new Error("Email delivery is not configured");

  return {
    transport,
    from: getEmailFromAddress(),
    recipient: formatRecipient(email.toName, email.to),
    idempotencyKey: emailIdempotencyKey(email.seed),
  };
}

async function captureInDevOutbox(
  ctx: MutationCtx | ActionCtx,
  prepared: PreparedEmail,
  email: OutgoingEmail,
  attachments?: EmailAttachment[],
): Promise<EmailHandle> {
  return {
    devOutboxId: await ctx.runMutation(internal.dev.outbox.capture, {
      from: prepared.from,
      to: prepared.recipient,
      replyTo: email.replyTo ?? undefined,
      subject: email.subject,
      html: email.html,
      attachments,
      idempotencyKey: prepared.idempotencyKey,
    }),
  };
}

export async function sendEmail(
  ctx: MutationCtx | ActionCtx,
  email: OutgoingEmail,
): Promise<SendEmailResult> {
  const prepared = await prepareEmail(ctx, email);

  if ("suppressed" in prepared) return prepared;

  switch (prepared.transport) {
    case "resend":
      return {
        resendEmailId: await resend.sendEmail(ctx, {
          from: prepared.from,
          to: prepared.recipient,
          replyTo: email.replyTo ? [email.replyTo] : undefined,
          subject: email.subject,
          html: email.html,
          idempotencyKey: prepared.idempotencyKey,
        }),
      };
    case "devOutbox":
      return await captureInDevOutbox(ctx, prepared, email);
    default: {
      const unknown: never = prepared.transport;
      throw new Error(`Unknown email transport: ${String(unknown)}`);
    }
  }
}

export async function sendEmailWithAttachments(
  ctx: ActionCtx,
  email: OutgoingEmail,
  attachments: EmailAttachment[],
): Promise<SendEmailWithAttachmentsResult> {
  if (attachments.length === 0) {
    const queued = await sendEmail(ctx, email);

    return "suppressed" in queued ? queued : { ...queued, handoff: "queued" };
  }

  const prepared = await prepareEmail(ctx, email);

  if ("suppressed" in prepared) return prepared;

  switch (prepared.transport) {
    case "resend":
      return {
        resendEmailId: await sendManualEmail(ctx, prepared, email, attachments),
        handoff: "sent",
      };
    case "devOutbox":
      return {
        ...(await captureInDevOutbox(ctx, prepared, email, attachments)),
        handoff: "sent",
      };
    default: {
      const unknown: never = prepared.transport;
      throw new Error(`Unknown email transport: ${String(unknown)}`);
    }
  }
}

async function sendManualEmail(
  ctx: ActionCtx,
  prepared: PreparedEmail,
  email: OutgoingEmail,
  attachments: EmailAttachment[],
): Promise<EmailId> {
  const replyTo = email.replyTo ? [email.replyTo] : undefined;

  const claim = await ctx.runMutation(internal.lib.manualEmails.claim, {
    idempotencyKey: prepared.idempotencyKey,
    from: prepared.from,
    to: prepared.recipient,
    replyTo,
    subject: email.subject,
  });

  if (!claim.needsSend) return claim.resendEmailId;

  try {
    const resendId = await postEmailToResend(
      {
        from: prepared.from,
        to: [prepared.recipient],
        reply_to: replyTo,
        subject: email.subject,
        html: email.html,
        attachments: attachments.map((attachment) => ({
          filename: attachment.filename,
          content_type: attachment.contentType,
          content: base64FromText(attachment.text),
        })),
      },
      prepared.idempotencyKey,
    );

    await ctx.runMutation(components.resend.lib.updateManualEmail, {
      emailId: claim.resendEmailId,
      status: "sent",
      resendId,
    });
  } catch (error) {
    await ctx.runMutation(components.resend.lib.updateManualEmail, {
      emailId: claim.resendEmailId,
      status: "failed",
      errorMessage: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }

  return claim.resendEmailId;
}

const RESEND_EMAILS_URL = "https://api.resend.com/emails";

const RESEND_SEND_ATTEMPTS = 4;

const RESEND_RETRY_BASE_MS = 1_000;

function isRetryableResendStatus(status: number): boolean {
  return status === 409 || status === 429 || status >= 500;
}

function resendRetryDelayMs(response: Response, attempt: number): number {
  const retryAfterSeconds = Number(response.headers.get("retry-after"));

  if (Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0) return retryAfterSeconds * 1_000;

  return resendBackoffMs(attempt);
}

function resendBackoffMs(attempt: number): number {
  return RESEND_RETRY_BASE_MS * 2 ** (attempt - 1);
}

type ResendEmailPayload = {
  from: string;
  to: string[];
  reply_to?: string[];
  subject: string;
  html: string;
  attachments: { filename: string; content_type: string; content: string }[];
};

const resendSendResponse = z.object({ id: z.string() });

async function postEmailToResend(
  payload: ResendEmailPayload,
  idempotencyKey: string,
): Promise<string> {
  for (let attempt = 1; ; attempt++) {
    const isLastAttempt = attempt >= RESEND_SEND_ATTEMPTS;
    let response: Response;

    try {
      response = await fetch(RESEND_EMAILS_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify(payload),
      });
    } catch (error) {
      if (isLastAttempt) throw error;

      await waitBeforeResendRetry(resendBackoffMs(attempt));

      continue;
    }

    if (!response.ok) {
      if (isLastAttempt || !isRetryableResendStatus(response.status)) {
        throw new Error(`Resend rejected the email (${response.status}): ${await response.text()}`);
      }

      await waitBeforeResendRetry(resendRetryDelayMs(response, attempt));

      continue;
    }

    return resendSendResponse.parse(await response.json()).id;
  }
}

async function waitBeforeResendRetry(delayMs: number): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, delayMs);
  });
}

function base64FromText(text: string): string {
  let binary = "";

  for (const byte of new TextEncoder().encode(text)) binary += String.fromCodePoint(byte);

  return btoa(binary);
}
