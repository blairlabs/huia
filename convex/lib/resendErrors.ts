import type { EmailId } from "@convex-dev/resend";
import * as Data from "effect/Data";

/** Failure returned when email delivery or Resend webhook configuration is missing or invalid. */
export class EmailConfigError extends Data.TaggedError("EmailConfigError")<{
  readonly operation:
    | "prepareEmail"
    | "sendEmail"
    | "postEmailToResend"
    | "sendConfirmationEmail"
    | "sendCampaignTest"
    | "handleResendEventWebhook";
  readonly reason: "TransportNotConfigured" | "WebhookSecretMissing" | "WebhookSecretInvalid";
  readonly idempotencyKey?: string;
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
  /** How long Resend asked to be left alone, when it said so. */
  readonly retryAfterMs?: number;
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
