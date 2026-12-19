import { Resend } from "@convex-dev/resend";
import type { EmailId, EmailStatus } from "@convex-dev/resend";
import { Data, Result } from "effect";
import { z } from "zod";
import { components, internal } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { env } from "@/convex/_generated/server";
import type { ActionCtx, MutationCtx, QueryCtx } from "@/convex/_generated/server";
import type { EmailAttachment } from "@/convex/lib/emailAttachment";
import { emailIdempotencyKey } from "@/convex/lib/emailSendSeed";
import type { EmailSendSeed } from "@/convex/lib/emailSendSeed";
import { isLocalDeployment } from "@/convex/lib/localMode";
import type { EmailHandoff } from "@/shared/confirmation-email";
import { casesHandled } from "@/shared/defects";
import type { EmailSuppressionReason } from "@/shared/email-suppression";
import { parseJson } from "@/shared/json";

/** Failure returned when email delivery or Resend webhook configuration is missing or invalid. */
export class EmailConfigError extends Data.TaggedError("EmailConfigError")<{
  readonly operation:
    | "prepareEmail"
    | "sendEmail"
    | "postEmailToResend"
    | "sendConfirmationEmail"
    | "handleResendEventWebhook";
  readonly reason: "TransportNotConfigured" | "WebhookSecretMissing" | "WebhookSecretInvalid";
  readonly message: string;
  readonly cause?: unknown;
}> {}

/** Failure returned when Resend or its Convex component rejects an email send or cancellation. */
export class ResendProviderRejectedError extends Data.TaggedError("ResendProviderRejectedError")<{
  readonly operation: "sendEmail" | "postEmailToResend" | "cancelEmail";
  readonly reason: "Rejected" | "EmailNotFound";
  readonly emailId?: EmailId;
  readonly idempotencyKey?: string;
  readonly status?: number;
  readonly message: string;
  readonly cause: unknown;
}> {}

/** Failure returned when Resend is unreachable, rate-limited, or returns a conflict or server error after retries. */
export class ResendProviderUnavailableError extends Data.TaggedError(
  "ResendProviderUnavailableError",
)<{
  readonly operation: "postEmailToResend";
  readonly reason: "NetworkError" | "RateLimited" | "Conflict" | "ServerError";
  readonly idempotencyKey: string;
  readonly status?: number;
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
 * Send an email with attachments from a Node action, or queue it when attachments are empty, skipping any Suppressed address.
 *
 * @returns `SendEmailWithAttachmentsResult` on success, `EmailConfigError` when no email transport is configured, `ResendProviderRejectedError` when Resend rejects the email request, or `ResendProviderUnavailableError` when Resend is unreachable, rate-limited, or returns a conflict or server error after retries.
 */
export async function sendEmailWithAttachments(
  ctx: ActionCtx,
  email: OutgoingEmail,
  attachments: EmailAttachment[],
): Promise<Result.Result<SendEmailWithAttachmentsResult, SendEmailWithAttachmentsError>> {
  if (attachments.length === 0) {
    return Result.map(await sendEmail(ctx, email), (outcome) =>
      "suppressed" in outcome ? outcome : { ...outcome, handoff: "queued" },
    );
  }

  const prepared = await prepareEmail(ctx, email);

  if (Result.isFailure(prepared)) return Result.fail(prepared.failure);

  if ("suppressed" in prepared.success) return Result.succeed(prepared.success);

  switch (prepared.success.transport) {
    case "resend":
      return Result.map(
        await sendManualEmail(ctx, prepared.success, email, attachments),
        (resendEmailId) => ({ resendEmailId, handoff: "sent" }),
      );
    case "devOutbox":
      return Result.succeed({
        ...(await captureInDevOutbox(ctx, prepared.success, email, attachments)),
        handoff: "sent",
      });
    default:
      return casesHandled(prepared.success.transport, "Unknown email transport");
  }
}

async function sendManualEmail(
  ctx: ActionCtx,
  prepared: PreparedEmail,
  email: OutgoingEmail,
  attachments: EmailAttachment[],
): Promise<Result.Result<EmailId, SendEmailWithAttachmentsError>> {
  const replyTo = email.replyTo ? [email.replyTo] : undefined;

  const claim = await ctx.runMutation(internal.lib.manualEmails.claim, {
    idempotencyKey: prepared.idempotencyKey,
    from: prepared.from,
    to: prepared.recipient,
    replyTo,
    subject: email.subject,
  });

  if (!claim.needsSend) return Result.succeed(claim.resendEmailId);

  const posted = await postEmailToResend(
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

  if (Result.isFailure(posted)) {
    await ctx.runMutation(components.resend.lib.updateManualEmail, {
      emailId: claim.resendEmailId,
      status: "failed",
      errorMessage: posted.failure.message,
    });

    return Result.fail(posted.failure);
  }

  await ctx.runMutation(components.resend.lib.updateManualEmail, {
    emailId: claim.resendEmailId,
    status: "sent",
    resendId: posted.success,
  });

  return Result.succeed(claim.resendEmailId);
}

const RESEND_EMAILS_URL = "https://api.resend.com/emails";

const RESEND_SEND_ATTEMPTS = 4;

const RESEND_RETRY_BASE_MS = 1_000;

const RESEND_RESPONSE_BODY_TIMEOUT_MS = 1_000;

function isRetryableResendStatus(status: number): boolean {
  return status === 409 || status === 429 || status >= 500;
}

function unavailableReasonForStatus(status: number): "Conflict" | "RateLimited" | "ServerError" {
  if (status === 409) return "Conflict";

  if (status === 429) return "RateLimited";

  return "ServerError";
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

const resendInvalidIdempotentRequest = z.object({ name: z.literal("invalid_idempotent_request") });

function isInvalidIdempotentRequest(body: Result.Result<string, Error>): boolean {
  if (Result.isFailure(body)) return false;

  const parsedJson = parseJson(body.success);

  return (
    Result.isSuccess(parsedJson) &&
    resendInvalidIdempotentRequest.safeParse(parsedJson.success).success
  );
}

function warnUnreadableAcceptedResponse(
  reason: "UnreadableBody" | "InvalidJson" | "UnexpectedPayload",
  status: number,
  idempotencyKey: string,
): undefined {
  console.warn("Resend accepted the email but its response could not be read", {
    operation: "postEmailToResend",
    reason,
    status,
    idempotencyKey,
  });

  return undefined;
}

async function acceptedResendEmailId(
  response: Response,
  requestController: AbortController,
  idempotencyKey: string,
): Promise<string | undefined> {
  const body = await readResendResponseText(response, requestController);

  if (Result.isFailure(body)) {
    return warnUnreadableAcceptedResponse("UnreadableBody", response.status, idempotencyKey);
  }

  const parsedJson = parseJson(body.success);

  if (Result.isFailure(parsedJson)) {
    return warnUnreadableAcceptedResponse("InvalidJson", response.status, idempotencyKey);
  }

  const parsedResponse = resendSendResponse.safeParse(parsedJson.success);

  if (!parsedResponse.success) {
    return warnUnreadableAcceptedResponse("UnexpectedPayload", response.status, idempotencyKey);
  }

  return parsedResponse.data.id;
}

async function readResendResponseText(
  response: Response,
  requestController: AbortController,
): Promise<Result.Result<string, Error>> {
  const timer = setTimeout(() => requestController.abort(), RESEND_RESPONSE_BODY_TIMEOUT_MS);

  try {
    return Result.succeed(await response.text());
  } catch (cause) {
    return Result.fail(
      cause instanceof Error ? cause : new Error("Failed to read Resend response body", { cause }),
    );
  } finally {
    clearTimeout(timer);
  }
}

async function postEmailToResend(
  payload: ResendEmailPayload,
  idempotencyKey: string,
): Promise<Result.Result<string | undefined, SendEmailWithAttachmentsError>> {
  const apiKey = env.RESEND_API_KEY;

  if (!apiKey) {
    return Result.fail(
      new EmailConfigError({
        operation: "postEmailToResend",
        reason: "TransportNotConfigured",
        message:
          "Email could not be sent because email delivery is not configured. Configure email delivery and retry.",
      }),
    );
  }

  const requestBody = JSON.stringify(payload);

  for (let attempt = 1; ; attempt++) {
    const isLastAttempt = attempt >= RESEND_SEND_ATTEMPTS;
    const requestController = new AbortController();
    let response: Response;

    try {
      response = await fetch(RESEND_EMAILS_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: requestBody,
        signal: requestController.signal,
      });
    } catch (cause) {
      if (isLastAttempt) {
        return Result.fail(
          new ResendProviderUnavailableError({
            operation: "postEmailToResend",
            reason: "NetworkError",
            idempotencyKey,
            message:
              "Email could not be sent because Resend could not be reached after retrying. Check delivery status or retry shortly.",
            cause,
          }),
        );
      }

      await waitBeforeResendRetry(resendBackoffMs(attempt));

      continue;
    }

    if (!response.ok) {
      const conflictBody =
        response.status === 409 ? await readResendResponseText(response, requestController) : null;

      const isIdempotencyConflict =
        conflictBody !== null && isInvalidIdempotentRequest(conflictBody);

      const isRetryable = !isIdempotencyConflict && isRetryableResendStatus(response.status);

      if (!isLastAttempt && isRetryable) {
        await waitBeforeResendRetry(resendRetryDelayMs(response, attempt));

        continue;
      }

      const body = conflictBody ?? (await readResendResponseText(response, requestController));
      const cause = Result.isSuccess(body) ? body.success : body.failure;

      if (isIdempotencyConflict) {
        return Result.fail(
          new ResendProviderRejectedError({
            operation: "postEmailToResend",
            reason: "Rejected",
            status: response.status,
            idempotencyKey,
            message:
              "Email could not be sent because Resend already received a different email with the same idempotency key (HTTP 409 invalid_idempotent_request). Check delivery status instead of retrying.",
            cause,
          }),
        );
      }

      if (isRetryable) {
        const reason = unavailableReasonForStatus(response.status);

        return Result.fail(
          new ResendProviderUnavailableError({
            operation: "postEmailToResend",
            reason,
            status: response.status,
            idempotencyKey,
            message: `Email could not be sent because Resend returned HTTP ${response.status} (${reason}) after retrying. Check delivery status or retry shortly.`,
            cause,
          }),
        );
      }

      return Result.fail(
        new ResendProviderRejectedError({
          operation: "postEmailToResend",
          reason: "Rejected",
          status: response.status,
          idempotencyKey,
          message: `Email could not be sent because Resend rejected the request (HTTP ${response.status}). Verify the email payload and Resend configuration before retrying.`,
          cause,
        }),
      );
    }

    return Result.succeed(await acceptedResendEmailId(response, requestController, idempotencyKey));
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
