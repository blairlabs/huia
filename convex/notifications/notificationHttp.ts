import type { DiscordWebhookPayload } from "@/shared/notification-discord";
import type { PushoverMessage } from "@/shared/notification-pushover";

/** Maximum total delivery attempts (initial send plus retries) for a single Notification event. */
export const NOTIFICATION_DELIVERY_ATTEMPTS = 3;

/** JSON request body sent to external HTTP Notification channels (Discord webhooks or Pushover). */
export type NotificationPayload = DiscordWebhookPayload | PushoverMessage;

const RETRY_DELAYS_MS = [2_000, 10_000] as const;

const HTTP_TIMEOUT_MS = 10_000;

/** Result of a single Notification delivery attempt across HTTP or email channels, including retry timing metadata on failure. */
export type NotificationDeliveryOutcome =
  | { ok: true }
  | { ok: false; status: number; retryAfterMs: number; error: string };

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

async function readFailureBody(response: Response): Promise<NotificationFailureBody> {
  const body: unknown = await response.json().catch(() => null);
  const failure: NotificationFailureBody = {};

  if (!isNotificationErrorBody(body)) return failure;

  const detail = errorDetail(body);

  if (detail) failure.detail = detail.slice(0, 300);

  if (isPositiveNumber(body.retry_after)) failure.retryAfterMs = body.retry_after * 1_000;

  return failure;
}

function headerRetryAfterMs(response: Response): number | undefined {
  const value = Number.parseFloat(response.headers.get("retry-after") ?? "");

  return Number.isFinite(value) && value > 0 ? value * 1_000 : undefined;
}

/** Report whether a failed delivery outcome is eligible for retry (HTTP 429 rate limits or 5xx server errors). */
export function isRetryableNotificationOutcome(
  outcome: NotificationDeliveryOutcome,
): outcome is Extract<NotificationDeliveryOutcome, { ok: false }> {
  return !outcome.ok && (outcome.status === 429 || outcome.status >= 500);
}

/** Return the retry backoff delay in milliseconds, honouring the provider's retry-after delay on HTTP 429 responses. */
export function notificationRetryDelayMs(
  outcome: NotificationDeliveryOutcome,
  attempt: number,
): number {
  if (!outcome.ok && outcome.status === 429) return outcome.retryAfterMs;

  return RETRY_DELAYS_MS[attempt] ?? RETRY_DELAYS_MS.at(-1);
}

/** POST a JSON Notification payload with redirects disabled and a timeout, mapping network, rate-limit, and HTTP errors into an outcome. */
export async function postNotificationJson(
  url: string,
  payload: NotificationPayload,
  provider: string,
): Promise<NotificationDeliveryOutcome> {
  let response: Response;

  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      redirect: "error",
      signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
    });
  } catch {
    return {
      ok: false,
      status: 0,
      retryAfterMs: RETRY_DELAYS_MS[0],
      error: `Could not reach ${provider}`,
    };
  }

  if (response.ok) {
    await response.body?.cancel().catch(() => {});

    return { ok: true };
  }

  const body = await readFailureBody(response);

  const retryAfterMs = headerRetryAfterMs(response) ?? body.retryAfterMs ?? RETRY_DELAYS_MS[0];

  if (response.status === 429) {
    return {
      ok: false,
      status: 429,
      retryAfterMs,
      error: `${provider} rate limited the request`,
    };
  }

  return {
    ok: false,
    status: response.status,
    retryAfterMs,
    error: body.detail
      ? `${provider}: ${body.detail}`
      : `${provider} responded with ${response.status}`,
  };
}
