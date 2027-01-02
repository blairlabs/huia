import { Resend } from "@convex-dev/resend";
import type { EmailId, EmailStatus } from "@convex-dev/resend";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import { components, internal } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { env } from "@/convex/_generated/server";
import type { ActionCtx, MutationCtx, QueryCtx } from "@/convex/_generated/server";
import type { EmailAttachment } from "@/convex/lib/emailAttachment";
import { emailIdempotencyKey } from "@/convex/lib/emailSendSeed";
import type { EmailSendSeed } from "@/convex/lib/emailSendSeed";
import { isLocalDeployment } from "@/convex/lib/localMode";
import { ResendApi } from "@/convex/lib/resendApi";
import type { ResendApiError } from "@/convex/lib/resendApi";
import {
  EmailAlreadySentError,
  EmailConfigError,
  ResendProviderRejectedError,
  ResendWebhookVerificationError,
} from "@/convex/lib/resendErrors";
import type { ResendProviderUnavailableError } from "@/convex/lib/resendErrors";
import { retryRefusedMutation } from "@/convex/lib/writeConflicts";
import type { EmailHandoff } from "@/shared/confirmation-email";
import { casesHandled } from "@/shared/defects";
import type { EmailSuppressionReason } from "@/shared/email-suppression";

/** Typed failures returned by `sendEmail`. */
export type SendEmailError = EmailConfigError | ResendProviderRejectedError;

/** Typed failures returned by `sendEmailWithAttachments`. */
export type SendEmailWithAttachmentsError =
  | EmailConfigError
  | ResendProviderRejectedError
  | ResendProviderUnavailableError;

/** Typed failures returned by `cancelEmail`. */
export type CancelEmailError = EmailAlreadySentError | ResendProviderRejectedError;

/** Typed failures returned by `handleResendEventWebhook`. */
export type ResendWebhookError = EmailConfigError | ResendWebhookVerificationError;

function createResendClient(): Resend {
  return new Resend(components.resend, {
    testMode: false,
    webhookSecret: env.RESEND_WEBHOOK_SECRET ?? "",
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

function invalidWebhookSecretError(cause?: unknown): EmailConfigError {
  return new EmailConfigError({
    operation: "handleResendEventWebhook",
    reason: "WebhookSecretInvalid",
    message:
      "Resend webhook verification failed because the webhook secret is invalid. Update the webhook secret to a valid signing secret and retry.",
    cause,
  });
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
    return invalidWebhookSecretError(cause);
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

const SVIX_SECRET_PREFIX = "whsec_";

/**
 * Verify and dispatch an incoming Resend webhook request.
 *
 * @returns `Result.succeed(undefined)` once the event is handled, `EmailConfigError` when the webhook secret is missing or invalid, or `ResendWebhookVerificationError` when Svix signature or JSON payload verification fails.
 */
export async function handleResendEventWebhook(
  ctx: MutationCtx | ActionCtx,
  request: Request,
): Promise<Result.Result<void, ResendWebhookError>> {
  if (env.RESEND_WEBHOOK_SECRET === SVIX_SECRET_PREFIX) {
    return Result.fail(invalidWebhookSecretError());
  }

  try {
    await createResendClient().handleResendEventWebhook(ctx, request);

    return Result.succeed(undefined);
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

function headerText(text: string): string {
  return text.replaceAll(/\p{Cc}/gu, " ").trim();
}

function formatRecipient(name: string | undefined, address: string): string {
  const displayName = name && headerText(name);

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
  subject: string;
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
    from: env.EMAIL_FROM ?? "tickets@events.local",
    recipient: formatRecipient(email.toName, email.to),
    subject: headerText(email.subject),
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
      subject: prepared.subject,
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
          subject: prepared.success.subject,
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
 * `sendEmail` as an Effect, for action programs.
 *
 * @returns `SendEmailResult` on success, `EmailConfigError` when no email transport is configured, or `ResendProviderRejectedError` when the Resend component rejects the email contract.
 * @throws Dies with the rejection when a Convex query or mutation it runs rejects.
 */
export function queueEmail(
  ctx: ActionCtx,
  email: OutgoingEmail,
): Effect.Effect<SendEmailResult, SendEmailError> {
  return Effect.promise(() => retryRefusedMutation(() => sendEmail(ctx, email))).pipe(
    Effect.flatMap(Effect.fromResult),
  );
}

/**
 * Send an email with attachments from a Node action, or queue it when attachments are empty, skipping any Suppressed address.
 *
 * @returns `SendEmailWithAttachmentsResult` on success, `EmailConfigError` when no email transport is configured, `ResendProviderRejectedError` when Resend rejects the email request, or `ResendProviderUnavailableError` when Resend is unreachable, rate-limited, or returns a conflict or server error after retries.
 * @throws Dies with the rejection when a Convex query or mutation it runs rejects.
 */
export const sendEmailWithAttachments = Effect.fnUntraced(function* (
  ctx: ActionCtx,
  email: OutgoingEmail,
  attachments: EmailAttachment[],
): Effect.fn.Return<SendEmailWithAttachmentsResult, SendEmailWithAttachmentsError, ResendApi> {
  if (attachments.length === 0) {
    const queued = yield* queueEmail(ctx, email);

    return "suppressed" in queued ? queued : { ...queued, handoff: "queued" as const };
  }

  const prepared = yield* Effect.promise(() => prepareEmail(ctx, email)).pipe(
    Effect.flatMap(Effect.fromResult),
  );

  if ("suppressed" in prepared) return prepared;

  switch (prepared.transport) {
    case "resend":
      return {
        resendEmailId: yield* sendManualEmail(ctx, prepared, email, attachments),
        handoff: "sent" as const,
      };
    case "devOutbox":
      return {
        ...(yield* Effect.promise(() =>
          retryRefusedMutation(() => captureInDevOutbox(ctx, prepared, email, attachments)),
        )),
        handoff: "sent" as const,
      };
    default:
      return casesHandled(prepared.transport, "Unknown email transport");
  }
});

const sendManualEmail = Effect.fnUntraced(function* (
  ctx: ActionCtx,
  prepared: PreparedEmail,
  email: OutgoingEmail,
  attachments: EmailAttachment[],
): Effect.fn.Return<EmailId, ResendApiError, ResendApi> {
  const replyTo = email.replyTo ? [email.replyTo] : undefined;

  const claim = yield* Effect.promise(() =>
    retryRefusedMutation(() =>
      ctx.runMutation(internal.lib.manualEmails.claim, {
        idempotencyKey: prepared.idempotencyKey,
        from: prepared.from,
        to: prepared.recipient,
        replyTo,
        subject: prepared.subject,
      }),
    ),
  );

  if (!claim.needsSend) return claim.resendEmailId;

  const resendApi = yield* ResendApi;

  const resendId = yield* resendApi
    .sendEmail(
      {
        from: prepared.from,
        to: [prepared.recipient],
        reply_to: replyTo,
        subject: prepared.subject,
        html: email.html,
        attachments: attachments.map((attachment) => ({
          filename: attachment.filename,
          content_type: attachment.contentType,
          content: base64FromText(attachment.text),
        })),
      },
      prepared.idempotencyKey,
    )
    .pipe(
      Effect.tapError((error) =>
        Effect.promise(() =>
          retryRefusedMutation(() =>
            ctx.runMutation(components.resend.lib.updateManualEmail, {
              emailId: claim.resendEmailId,
              status: "failed",
              errorMessage: error.message,
            }),
          ),
        ),
      ),
    );

  yield* Effect.promise(() =>
    retryRefusedMutation(() =>
      ctx.runMutation(components.resend.lib.updateManualEmail, {
        emailId: claim.resendEmailId,
        status: "sent",
        resendId,
      }),
    ),
  );

  return claim.resendEmailId;
});

function base64FromText(text: string): string {
  let binary = "";

  for (const byte of new TextEncoder().encode(text)) binary += String.fromCodePoint(byte);

  return btoa(binary);
}
