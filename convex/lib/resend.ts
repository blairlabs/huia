import { Resend, type EmailId, type EmailStatus } from "@convex-dev/resend";
import { Data, Result } from "effect";
import { z } from "zod";
import { components, internal } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { env } from "@/convex/_generated/server";
import type { ActionCtx, MutationCtx, QueryCtx } from "@/convex/_generated/server";
import type { EmailAttachment } from "@/convex/lib/emailAttachment";
import { emailIdempotencyKey, type EmailSendSeed } from "@/convex/lib/emailSendSeed";
import { isLocalDeployment } from "@/convex/lib/localMode";
import type { EmailHandoff } from "@/shared/confirmation-email";
import { casesHandled } from "@/shared/defects";
import type { EmailSuppressionReason } from "@/shared/email-suppression";

/** Failure returned when email delivery or Resend webhook configuration is missing or invalid. */
export class EmailConfigError extends Data.TaggedError("EmailConfigError")<{
  readonly operation: "prepareEmail" | "sendEmail" | "handleResendEventWebhook";
  readonly reason: "TransportNotConfigured" | "WebhookSecretMissing" | "WebhookSecretInvalid";
  readonly message: string;
  readonly cause?: unknown;
}> {}

/** Failure returned when Resend or its Convex component rejects an email send or cancellation. */
export class ResendProviderRejectedError extends Data.TaggedError("ResendProviderRejectedError")<{
  readonly operation: "sendEmail" | "cancelEmail";
  readonly reason: "Rejected" | "EmailNotFound";
  readonly emailId?: EmailId;
  readonly idempotencyKey?: string;
  readonly message: string;
  readonly cause: unknown;
}> {}

/** Failure returned when cancelling a queued Resend email that has already left the queue. */
export class EmailAlreadySentError extends Data.TaggedError("EmailAlreadySentError")<{
  readonly operation: "cancelEmail";
  readonly reason: "AlreadySent";
  readonly emailId: EmailId;
  readonly message: string;
  readonly cause: unknown;
}> {}

/** Failure returned when an incoming Resend webhook fails Svix signature or JSON payload verification. */
export class ResendWebhookVerificationError extends Data.TaggedError(
  "ResendWebhookVerificationError",
)<{
  readonly operation: "handleResendEventWebhook";
  readonly reason: "InvalidSignature" | "InvalidPayload";
  readonly message: string;
  readonly cause: unknown;
}> {}

/** Typed failures returned by `sendEmail`. */
export type SendEmailError = EmailConfigError | ResendProviderRejectedError;

/** Typed failures returned by `cancelEmail`. */
export type CancelEmailError = EmailAlreadySentError | ResendProviderRejectedError;

/** Typed failures returned by `handleResendEventWebhook`. */
export type ResendWebhookError = EmailConfigError | ResendWebhookVerificationError;

function createResendClient(): Resend {
  return new Resend(components.resend, {
    testMode: false,
    onEmailEvent: internal.communications.campaignDispatch.handleEmailEvent,
  });
}

/** Look up the Resend delivery status for a tracked email ID, returning null when unknown. */
export async function getEmailStatus(
  ctx: QueryCtx | MutationCtx | ActionCtx,
  emailId: EmailId,
): Promise<EmailStatus | null> {
  return await createResendClient().status(ctx, emailId);
}

const EMAIL_ALREADY_SENT = "Email has already been sent";

const EMAIL_NOT_FOUND = "Email not found";

function classifyCancelEmailError(cause: unknown, emailId: EmailId): CancelEmailError | null {
  if (!(cause instanceof Error)) return null;

  if (cause.message.includes(EMAIL_ALREADY_SENT)) {
    return new EmailAlreadySentError({
      operation: "cancelEmail",
      reason: "AlreadySent",
      emailId,
      message:
        "Queued email could not be cancelled because it has already been sent. Inspect the email status instead of retrying cancellation.",
      cause,
    });
  }

  if (cause.message.includes(EMAIL_NOT_FOUND)) {
    return new ResendProviderRejectedError({
      operation: "cancelEmail",
      reason: "EmailNotFound",
      emailId,
      message:
        "Queued email could not be cancelled because the email record was not found. Verify the email ID before retrying.",
      cause,
    });
  }

  return null;
}

/**
 * Request cancellation of a queued Resend email that has not yet been sent.
 *
 * @returns `Result.succeed(undefined)` when cancelled, `EmailAlreadySentError` when the email has already left the queue, or `ResendProviderRejectedError` when the email record cannot be found.
 */
export async function cancelEmail(
  ctx: MutationCtx | ActionCtx,
  emailId: EmailId,
): Promise<Result.Result<void, CancelEmailError>> {
  try {
    await createResendClient().cancelEmail(ctx, emailId);

    return Result.succeed(undefined);
  } catch (cause) {
    const classified = classifyCancelEmailError(cause, emailId);

    if (classified) return Result.fail(classified);

    throw cause;
  }
}

function classifyResendWebhookError(cause: unknown): ResendWebhookError | null {
  if (cause instanceof SyntaxError) {
    return new ResendWebhookVerificationError({
      operation: "handleResendEventWebhook",
      reason: "InvalidPayload",
      message:
        "Resend webhook payload could not be parsed because the body is not valid JSON. Send a valid JSON webhook payload.",
      cause,
    });
  }

  if (!(cause instanceof Error)) return null;

  if (cause.message === "Webhook secret is not set") {
    return new EmailConfigError({
      operation: "handleResendEventWebhook",
      reason: "WebhookSecretMissing",
      message:
        "Resend webhook verification failed because the webhook secret is not configured. Configure the webhook secret and retry.",
      cause,
    });
  }

  if (
    cause.message === "Secret can't be empty." ||
    cause.message === "Expected secret to be of type string" ||
    cause.message.toLowerCase().includes("base64")
  ) {
    return new EmailConfigError({
      operation: "handleResendEventWebhook",
      reason: "WebhookSecretInvalid",
      message:
        "Resend webhook verification failed because the webhook secret is invalid. Update the webhook secret to a valid signing secret and retry.",
      cause,
    });
  }

  if (cause.name === "WebhookVerificationError") {
    return new ResendWebhookVerificationError({
      operation: "handleResendEventWebhook",
      reason: "InvalidSignature",
      message:
        "Resend webhook signature verification failed. Verify the Svix signing headers and secret before retrying.",
      cause,
    });
  }

  return null;
}

/**
 * Verify and dispatch an incoming Resend webhook request.
 *
 * @returns The HTTP `Response` from Resend handling on success, `EmailConfigError` when the webhook secret is missing or invalid, or `ResendWebhookVerificationError` when Svix signature or JSON payload verification fails.
 */
export async function handleResendEventWebhook(
  ctx: MutationCtx | ActionCtx,
  request: Request,
): Promise<Result.Result<Response, ResendWebhookError>> {
  try {
    return Result.succeed(await createResendClient().handleResendEventWebhook(ctx, request));
  } catch (cause) {
    const classified = classifyResendWebhookError(cause);

    if (classified) return Result.fail(classified);

    throw cause;
  }
}

type EmailTransport = "resend" | "devOutbox";

function emailTransport(): EmailTransport | null {
  if (env.RESEND_API_KEY) return "resend";

  if (isLocalDeployment()) return "devOutbox";

  return null;
}

/** Report whether email sending can use Resend or the local dev outbox. */
export function isEmailConfigured(): boolean {
  return emailTransport() !== null;
}

/** Return the configured sender address, defaulting to the local development address when unset. */
export function getEmailFromAddress(): string {
  return env.EMAIL_FROM ?? "tickets@events.local";
}

function formatRecipient(name: string | undefined, address: string): string {
  const displayName = name?.replaceAll(/\p{Cc}/gu, " ").trim();

  if (!displayName) return address;

  return `"${displayName.replaceAll(/[\\"]/g, String.raw`\$&`)}" <${address}>`;
}

/** Email payload and idempotency seed passed to the outgoing mail helpers. */
export type OutgoingEmail = {
  to: string;
  toName?: string;
  replyTo: string | null;
  subject: string;
  html: string;
  seed: EmailSendSeed;
};

/** Reference to a queued or captured email in either Resend or the local dev outbox. */
export type EmailHandle = { resendEmailId: EmailId } | { devOutboxId: Id<"devOutbox"> };

/** Outcome of sending an email: a transport handle or suppression by a Suppressed address record. */
export type SendEmailResult = EmailHandle | { suppressed: EmailSuppressionReason };

/** Outcome of sending an email with attachments, recording whether handoff was queued or sent directly, or skipped as a Suppressed address. */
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
): Promise<
  Result.Result<PreparedEmail | { suppressed: EmailSuppressionReason }, EmailConfigError>
> {
  const suppression: Doc<"emailSuppressions"> | null = await ctx.runQuery(
    internal.lib.emailSuppressions.find,
    { recipient: email.to },
  );

  if (suppression) return Result.succeed({ suppressed: suppression.reason });

  const transport = emailTransport();

  if (transport === null) {
    return Result.fail(
      new EmailConfigError({
        operation: "prepareEmail",
        reason: "TransportNotConfigured",
        message:
          "Email could not be queued because email delivery is not configured. Configure email delivery and retry.",
      }),
    );
  }

  return Result.succeed({
    transport,
    from: getEmailFromAddress(),
    recipient: formatRecipient(email.toName, email.to),
    idempotencyKey: emailIdempotencyKey(email.seed),
  });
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

function classifyResendComponentSendError(
  cause: unknown,
  idempotencyKey: string,
): SendEmailError | null {
  if (!(cause instanceof Error)) return null;

  if (cause.message === "API key is not set") {
    return new EmailConfigError({
      operation: "sendEmail",
      reason: "TransportNotConfigured",
      message:
        "Email could not be queued because email delivery is not configured. Configure email delivery and retry.",
      cause,
    });
  }

  if (
    cause.message.includes("Test mode is enabled") ||
    cause.message.includes("Either html/text") ||
    cause.message.includes("Cannot provide both") ||
    cause.message.includes("Subject is required")
  ) {
    return new ResendProviderRejectedError({
      operation: "sendEmail",
      reason: "Rejected",
      idempotencyKey,
      message: `Email could not be queued because Resend rejected the request (${cause.message}). Fix the email payload or Resend configuration and retry.`,
      cause,
    });
  }

  return null;
}

/**
 * Queue an email via Resend or capture it in the dev outbox, skipping any Suppressed address.
 *
 * @returns `SendEmailResult` on success, `EmailConfigError` when no email transport is configured, or `ResendProviderRejectedError` when the Resend component rejects the email contract.
 */
export async function sendEmail(
  ctx: MutationCtx | ActionCtx,
  email: OutgoingEmail,
): Promise<Result.Result<SendEmailResult, SendEmailError>> {
  const prepared = await prepareEmail(ctx, email);

  if (Result.isFailure(prepared)) return Result.fail(prepared.failure);

  if ("suppressed" in prepared.success) return Result.succeed(prepared.success);

  switch (prepared.success.transport) {
    case "resend": {
      try {
        const resendEmailId = await createResendClient().sendEmail(ctx, {
          from: prepared.success.from,
          to: prepared.success.recipient,
          replyTo: email.replyTo ? [email.replyTo] : undefined,
          subject: email.subject,
          html: email.html,
          idempotencyKey: prepared.success.idempotencyKey,
        });

        return Result.succeed({ resendEmailId });
      } catch (cause) {
        const classified = classifyResendComponentSendError(cause, prepared.success.idempotencyKey);

        if (classified) return Result.fail(classified);

        throw cause;
      }
    }

    case "devOutbox":
      return Result.succeed(await captureInDevOutbox(ctx, prepared.success, email));
    default:
      return casesHandled(prepared.success.transport, "Unknown email transport");
  }
}

/**
 * Send an email with attachments, or queue it when attachments are empty, skipping any Suppressed address.
 *
 * @throws {Error} Rejects if no transport is configured, the email contract is invalid, or the lookup or handoff fails.
 */
export async function sendEmailWithAttachments(
  ctx: ActionCtx,
  email: OutgoingEmail,
  attachments: EmailAttachment[],
): Promise<SendEmailWithAttachmentsResult> {
  if (attachments.length === 0) {
    const queued = await sendEmail(ctx, email);

    if (Result.isFailure(queued)) throw queued.failure;

    return "suppressed" in queued.success
      ? queued.success
      : { ...queued.success, handoff: "queued" };
  }

  const prepared = await prepareEmail(ctx, email);

  if (Result.isFailure(prepared)) throw prepared.failure;

  if ("suppressed" in prepared.success) return prepared.success;

  switch (prepared.success.transport) {
    case "resend":
      return {
        resendEmailId: await sendManualEmail(ctx, prepared.success, email, attachments),
        handoff: "sent",
      };
    case "devOutbox":
      return {
        ...(await captureInDevOutbox(ctx, prepared.success, email, attachments)),
        handoff: "sent",
      };
    default:
      return casesHandled(prepared.success.transport, "Unknown email transport");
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
