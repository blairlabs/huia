import { Data, Match, Option, Result } from "effect";
import type { Id } from "@/convex/_generated/dataModel";
import { shouldNeverHappen } from "@/shared/defects";
import { emailSuppressionMessage } from "@/shared/email-suppression";
import type { EmailSuppressionReason } from "@/shared/email-suppression";
import { parseJson } from "@/shared/json";
import type { DiscordWebhookPayload } from "@/shared/notification-discord";
import type { PushoverMessage } from "@/shared/notification-pushover";

/** Maximum total delivery attempts (initial send plus retries) for a single Notification event. */
export const NOTIFICATION_DELIVERY_ATTEMPTS = 3;

/** JSON request body sent to external HTTP Notification channels (Discord webhooks or Pushover). */
export type NotificationPayload = DiscordWebhookPayload | PushoverMessage;

/** External HTTP service that receives a Notification payload. */
export type NotificationHttpProvider = "Discord" | "Pushover";

const RETRY_DELAYS_MS = [2_000, 10_000] as const;

const HTTP_TIMEOUT_MS = 10_000;

const FAILURE_BODY_MAX_BYTES = 16_384;

/** Leaves room for the provider name and next step within the 300-character stored error. */
const FAILURE_DETAIL_MAX_CHARS = 200;

/** Failure returned when a Notification provider times out or the connection fails, leaving delivery unconfirmed. */
export class NotificationUnreachableError extends Data.TaggedError("NotificationUnreachableError")<{
  readonly operation: "postNotificationJson";
  readonly reason: "Timeout" | "NetworkError";
  readonly provider: NotificationHttpProvider;
  readonly message: string;
  readonly cause: unknown;
}> {}

/** Failure returned when a Notification provider answers with an unsuccessful HTTP status: 429 (`RateLimited`), 5xx (`ServerError`) or any other (`Rejected`). */
export class NotificationHttpStatusError extends Data.TaggedError("NotificationHttpStatusError")<{
  readonly operation: "postNotificationJson";
  readonly reason: "RateLimited" | "ServerError" | "Rejected";
  readonly provider: NotificationHttpProvider;
  readonly status: number;
  readonly retryAfterMs: number;
  readonly detail: string | null;
  readonly message: string;
}> {}

/** Failure returned when a Notification email cannot be handed to the email transport. */
export class NotificationEmailError extends Data.TaggedError("NotificationEmailError")<{
  readonly operation: "sendNotificationEmail";
  readonly reason: "NotConfigured" | "Rejected";
  readonly notificationId: Id<"notifications">;
  readonly message: string;
  readonly cause?: unknown;
}> {}

/** Failure returned when a Notification email address is suppressed after a bounce or complaint. */
export class NotificationEmailSuppressedError extends Data.TaggedError(
  "NotificationEmailSuppressedError",
)<{
  readonly operation: "sendNotificationEmail";
  readonly reason: "Suppressed";
  readonly notificationId: Id<"notifications">;
  readonly suppression: EmailSuppressionReason;
  readonly message: string;
}> {}

/** Failure of one Notification delivery attempt over any channel. */
export type NotificationDeliveryError =
  | NotificationUnreachableError
  | NotificationHttpStatusError
  | NotificationEmailError
  | NotificationEmailSuppressedError;

/** Build a `NotificationEmailError` for a Notification email that could not be handed to the email transport. */
export function notificationEmailError(
  notificationId: Id<"notifications">,
  reason: NotificationEmailError["reason"],
  cause?: unknown,
): NotificationEmailError {
  return new NotificationEmailError({
    operation: "sendNotificationEmail",
    reason,
    notificationId,
    message:
      reason === "NotConfigured"
        ? "Notification email was not sent because email delivery is not configured."
        : "Notification email was not sent because the email provider rejected it.",
    cause,
  });
}

/** Build a `NotificationEmailSuppressedError` for a Notification email address suppressed after a bounce or complaint. */
export function notificationEmailSuppressedError(
  notificationId: Id<"notifications">,
  suppression: EmailSuppressionReason,
): NotificationEmailSuppressedError {
  return new NotificationEmailSuppressedError({
    operation: "sendNotificationEmail",
    reason: "Suppressed",
    notificationId,
    suppression,
    message:
      "Notification email was not sent because the address is suppressed after a bounce or complaint.",
  });
}

type NotificationErrorBody = {
  errors?: unknown;
  error?: unknown;
  message?: unknown;
  retry_after?: unknown;
};

type NotificationFailureBody = {
  detail?: string;
  retryAfterMs?: number;
};

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isString);
}

function isPositiveNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function isNotificationErrorBody(value: unknown): value is NotificationErrorBody {
  return typeof value === "object" && value !== null;
}

function errorDetail(body: NotificationErrorBody): string | undefined {
  if (isStringArray(body.errors)) return body.errors[0];

  if (isString(body.error)) return body.error;

  if (isString(body.message)) return body.message;

  return undefined;
}

function transportFailureReason(cause: unknown): NotificationUnreachableError["reason"] | null {
  if (cause instanceof TypeError) return "NetworkError";

  if (cause instanceof Error && (cause.name === "TimeoutError" || cause.name === "AbortError")) {
    return "Timeout";
  }

  return null;
}

async function attemptTransport<A>(
  provider: NotificationHttpProvider,
  attempt: () => Promise<A>,
): Promise<Result.Result<A, NotificationUnreachableError>> {
  try {
    return Result.succeed(await attempt());
  } catch (cause) {
    const reason = transportFailureReason(cause);

    if (reason === null) throw cause;

    return Result.fail(
      new NotificationUnreachableError({
        operation: "postNotificationJson",
        reason,
        provider,
        message: `Notification request to ${provider} failed with ${reason} after up to ${HTTP_TIMEOUT_MS / 1_000} seconds, so delivery is unconfirmed.`,
        cause,
      }),
    );
  }
}

async function readBoundedText(body: ReadableStream<Uint8Array>): Promise<Option.Option<string>> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;

  for (;;) {
    const chunk = await reader.read();

    if (chunk.done) return Option.some(text + decoder.decode());

    bytes += chunk.value.byteLength;

    if (bytes > FAILURE_BODY_MAX_BYTES) {
      await reader.cancel();

      return Option.none();
    }

    text += decoder.decode(chunk.value, { stream: true });
  }
}

async function readFailureText(response: Response): Promise<Option.Option<string>> {
  if (!response.body) return Option.none();

  return await readBoundedText(response.body).catch(() => Option.none<string>());
}

async function readFailureBody(response: Response): Promise<NotificationFailureBody> {
  const text = await readFailureText(response);

  if (Option.isNone(text)) return {};

  const body = parseJson(text.value);

  if (Result.isFailure(body) || !isNotificationErrorBody(body.success)) return {};

  const failure: NotificationFailureBody = {};
  const detail = errorDetail(body.success);

  if (detail) failure.detail = detail.slice(0, 300);

  if (isPositiveNumber(body.success.retry_after)) {
    failure.retryAfterMs = body.success.retry_after * 1_000;
  }

  return failure;
}

function httpFailureReason(status: number): NotificationHttpStatusError["reason"] {
  if (status === 429) return "RateLimited";

  return status >= 500 ? "ServerError" : "Rejected";
}

function headerRetryAfterMs(response: Response): number | undefined {
  const value = Number.parseFloat(response.headers.get("retry-after") ?? "");

  return Number.isFinite(value) && value > 0 ? value * 1_000 : undefined;
}

/** Return the backoff in milliseconds before retrying a transient delivery failure (HTTP 429 or 5xx), honouring the provider's retry-after delay on 429, or `null` when the failure is not retried. */
export function notificationRetryDelayMs(
  error: NotificationDeliveryError,
  attempt: number,
): number | null {
  const backoff: number = RETRY_DELAYS_MS[attempt] ?? RETRY_DELAYS_MS[1];

  return Match.valueTags(error, {
    NotificationHttpStatusError: ({ reason, retryAfterMs }) =>
      Match.value(reason).pipe(
        Match.when("RateLimited", () => retryAfterMs),
        Match.when("ServerError", () => backoff),
        Match.when("Rejected", () => null),
        Match.exhaustive,
      ),
    NotificationUnreachableError: () => null,
    NotificationEmailError: () => null,
    NotificationEmailSuppressedError: () => null,
  });
}

/**
 * Return the redaction-ready text recorded on the Notification and shown to admins for a failed delivery attempt, using `emailErrorLabel` when the email provider rejected the send.
 *
 * @throws {Error} When a suppression reason is outside the stored union, via `emailSuppressionMessage`.
 */
export function notificationFailureText(
  error: NotificationDeliveryError,
  emailErrorLabel: string,
): string {
  return Match.valueTags(error, {
    NotificationUnreachableError: ({ provider }) =>
      `Could not reach ${provider}. Check ${provider}, then send a test message.`,
    NotificationHttpStatusError: ({ provider, reason, status, detail }) => {
      if (reason === "RateLimited") {
        return `${provider} rate limited the request. Wait a few minutes, then send a test message.`;
      }

      const failure = detail
        ? `${provider}: ${detail.slice(0, FAILURE_DETAIL_MAX_CHARS)}`
        : `${provider} responded with ${status}`;

      return `${failure}. Check the ${provider} connection, then send a test message.`;
    },
    NotificationEmailError: ({ reason }) =>
      reason === "NotConfigured"
        ? "Email delivery is not configured. Ask the person who runs Huia to set it up."
        : emailErrorLabel,
    NotificationEmailSuppressedError: ({ suppression }) => emailSuppressionMessage(suppression),
  });
}

/**
 * POST a JSON Notification payload with redirects disabled and a timeout.
 *
 * @param url - Endpoint already validated by its channel parser (`parseDiscordWebhookUrl`) or a fixed provider endpoint.
 * @returns Success when the provider accepts the payload, or a `NotificationUnreachableError` (timeout or network failure) or `NotificationHttpStatusError`.
 * @throws {Error} When `url` is not a URL, because every caller passes a parsed or constant endpoint.
 */
export async function postNotificationJson(
  url: string,
  payload: NotificationPayload,
  provider: NotificationHttpProvider,
): Promise<Result.Result<void, NotificationUnreachableError | NotificationHttpStatusError>> {
  if (!URL.canParse(url)) shouldNeverHappen("Notification endpoint must be a parsed URL");

  const body = JSON.stringify(payload);

  const sent = await attemptTransport(provider, () =>
    fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
      redirect: "error",
      signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
    }),
  );

  if (Result.isFailure(sent)) return Result.fail(sent.failure);

  const response = sent.success;

  if (response.ok) {
    await response.body?.cancel().catch(() => {});

    return Result.void;
  }

  const failure = await readFailureBody(response);

  return Result.fail(
    new NotificationHttpStatusError({
      operation: "postNotificationJson",
      reason: httpFailureReason(response.status),
      provider,
      status: response.status,
      retryAfterMs: headerRetryAfterMs(response) ?? failure.retryAfterMs ?? RETRY_DELAYS_MS[0],
      detail: failure.detail ?? null,
      message: `Notification request to ${provider} failed with HTTP ${response.status}.`,
    }),
  );
}
