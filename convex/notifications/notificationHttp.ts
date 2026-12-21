import { Context, Data, Effect, Layer, Match, Option, Predicate, Schedule, Schema } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import type { HttpClientError, HttpClientResponse } from "effect/http";
import type { Id } from "@/convex/_generated/dataModel";
import {
  outboundHttpClientLayer,
  outboundHttpFailure,
  readCappedText,
  withRedactedUrlSpans,
} from "@/convex/lib/outboundHttp";
import type { OutboundHttpFailure } from "@/convex/lib/outboundHttp";
import { casesHandled, shouldNeverHappen } from "@/shared/defects";
import type { EmailSuppressionReason } from "@/shared/email-suppression";
import type { NotificationFailure } from "@/shared/notification-failure";
import type { DiscordWebhookPayload } from "@/shared/notification-discord";
import type { PushoverMessage } from "@/shared/notification-pushover";

/** JSON request body sent to external HTTP Notification channels (Discord webhooks or Pushover). */
export type NotificationPayload = DiscordWebhookPayload | PushoverMessage;

/** External HTTP service that receives a Notification payload. */
export type NotificationHttpProvider = "Discord" | "Pushover";

/** Budget for each attempt to get response headers, and again for reading a failure body. */
const HTTP_TIMEOUT_SECONDS = 10;

const FAILURE_BODY_MAX_BYTES = 16_384;

/** Waits 2 seconds before the second attempt and 10 seconds before the third: `2 s × 5^n`, capped by `RETRIES`. */
const RETRY_BACKOFF = Schedule.exponential("2 seconds", 5);

/** Retries after the first attempt, so a delivery makes three attempts in all. */
const RETRIES = 2;

/** Longest provider `Retry-After` honoured; a longer wait is not retried and the delivery is recorded as rate-limited. */
const RETRY_AFTER_MAX = "60 seconds";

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

/**
 * Return the failure recorded on the Notification for a failed delivery attempt, before redaction.
 *
 * @throws {Error} When a suppression reason is outside the stored union.
 */
export function notificationFailure(error: NotificationDeliveryError): NotificationFailure {
  return Match.valueTags(error, {
    NotificationUnreachableError: (): NotificationFailure => ({ reason: "unreachable" }),
    NotificationHttpStatusError: ({ reason, status, detail }): NotificationFailure => ({
      reason: Match.value(reason).pipe(
        Match.when("RateLimited", () => "rate-limited" as const),
        Match.when("ServerError", () => "provider-error" as const),
        Match.when("Rejected", () => "rejected" as const),
        Match.exhaustive,
      ),
      status,
      ...(detail === null ? null : { detail }),
    }),
    NotificationEmailError: ({ reason }): NotificationFailure => ({
      reason: reason === "NotConfigured" ? "email-not-configured" : "email-rejected",
    }),
    NotificationEmailSuppressedError: ({ suppression }): NotificationFailure => {
      switch (suppression) {
        case "hard_bounce":
          return { reason: "email-suppressed-bounce" };
        case "complaint":
          return { reason: "email-suppressed-complaint" };
        default:
          return casesHandled(suppression, "Unknown email suppression reason");
      }
    },
  });
}

/** Failure of one Notification request to Discord or Pushover. */
export type NotificationHttpError = NotificationUnreachableError | NotificationHttpStatusError;

/** Failure bodies whose message is shown as the failure detail: Pushover's `errors`, then a plain `error`, then Discord's `message`. */
const NotificationFailureBody = Schema.fromJsonString(
  Schema.Union([
    Schema.Struct({ errors: Schema.Array(Schema.String) }),
    Schema.Struct({ error: Schema.String }),
    Schema.Struct({ message: Schema.String }),
  ]),
);

const decodeNotificationFailureBody = Schema.decodeUnknownOption(NotificationFailureBody);

function failureBodyDetail(body: typeof NotificationFailureBody.Type): string | undefined {
  if ("errors" in body) return body.errors[0];

  return "error" in body ? body.error : body.message;
}

function failureDetail(text: string): string | null {
  const detail = decodeNotificationFailureBody(text).pipe(
    Option.flatMap((body) => Option.fromUndefinedOr(failureBodyDetail(body))),
    Option.getOrNull,
  );

  return detail === "" ? null : detail;
}

/** Reads the provider's failure detail from a capped body; a body that cannot be read in time, is too large or names no detail gives `null`. */
function readFailureDetail(
  response: HttpClientResponse.HttpClientResponse,
): Effect.Effect<string | null> {
  return readCappedText(response, FAILURE_BODY_MAX_BYTES).pipe(
    Effect.timeout(`${HTTP_TIMEOUT_SECONDS} seconds`),
    Effect.map(failureDetail),
    Effect.catchTags({
      HttpClientError: () => Effect.succeed(null),
      ResponseBodyTooLargeError: () => Effect.succeed(null),
      TimeoutError: () => Effect.succeed(null),
    }),
  );
}

function httpFailureReason(status: number): NotificationHttpStatusError["reason"] {
  if (status === 429) return "RateLimited";

  return status >= 500 ? "ServerError" : "Rejected";
}

function notificationHttpStatusError(
  provider: NotificationHttpProvider,
  status: number,
  detail: string | null,
): NotificationHttpStatusError {
  return new NotificationHttpStatusError({
    operation: "postNotificationJson",
    reason: httpFailureReason(status),
    provider,
    status,
    detail,
    message: `Notification request to ${provider} failed with HTTP ${status}.`,
  });
}

/**
 * Builds the unreachable failure for a request that got no response.
 *
 * @throws {Error} For a body or status failure, because the request reads no body and handles statuses first.
 */
function notificationUnreachableError(
  provider: NotificationHttpProvider,
  failure: OutboundHttpFailure,
): NotificationUnreachableError {
  switch (failure.reason) {
    case "Timeout":
    case "Network": {
      const reason = failure.reason === "Timeout" ? "Timeout" : "NetworkError";

      return new NotificationUnreachableError({
        operation: "postNotificationJson",
        reason,
        provider,
        message: `Notification request to ${provider} failed with ${reason} after up to ${HTTP_TIMEOUT_SECONDS} seconds, so delivery is unconfirmed.`,
        cause: failure.cause,
      });
    }

    case "HttpStatus":
    case "ReadBody":
    case "TooLarge":
      return shouldNeverHappen(`Notification request failed reading a body (${failure.reason})`);
    default:
      return casesHandled(failure, "Unknown outbound request failure");
  }
}

function failNotificationRequest(provider: NotificationHttpProvider) {
  return <A, R>(
    request: Effect.Effect<A, HttpClientError.HttpClientError, R>,
  ): Effect.Effect<A, NotificationHttpError, R> =>
    request.pipe(
      Effect.catchReason(
        "HttpClientError",
        "StatusCodeError",
        ({ response }) =>
          readFailureDetail(response).pipe(
            Effect.flatMap((detail) =>
              Effect.fail(notificationHttpStatusError(provider, response.status, detail)),
            ),
          ),
        (_reason, error) =>
          outboundHttpFailure(error).pipe(
            Effect.flatMap((failure) =>
              Effect.fail(notificationUnreachableError(provider, failure)),
            ),
          ),
      ),
    );
}

/** Whether a failure is one a delivery retries: HTTP 429 or any 5xx, never another status or an unreachable provider. */
function isRetriedFailure(error: HttpClientError.HttpClientError): boolean {
  const { reason } = error;

  if (!Predicate.isTagged(reason, "StatusCodeError")) return false;

  const { status } = reason.response;

  return status === 429 || status >= 500;
}

/** Replaces a Discord webhook token, the last segment of a webhook URL's path, with `REDACTED`. */
function redactDiscordWebhookToken(url: string): string {
  return url.replace(/(\/webhooks\/\d+\/)[^/?#]+/, "$1REDACTED");
}

/** Posts Notification payloads to Discord webhooks and Pushover. */
export interface INotificationHttp {
  /**
   * POSTs a JSON payload once, for a test send an organiser is waiting on.
   *
   * @param url - Endpoint already validated by its channel parser (`parseDiscordWebhookUrl`) or a fixed provider endpoint.
   * @returns Success when the provider accepts the payload, `NotificationUnreachableError` on a timeout or network failure, or `NotificationHttpStatusError` for an unsuccessful status.
   */
  readonly post: (
    url: string,
    payload: NotificationPayload,
    provider: NotificationHttpProvider,
  ) => Effect.Effect<void, NotificationHttpError>;
  /**
   * POSTs a JSON payload like `post`, retrying HTTP 429 and 5xx after 2 seconds and then 10 seconds,
   * or after the provider's `Retry-After` when it is longer and at most 60 seconds.
   *
   * @returns Success when an attempt is accepted, or the last attempt's failure.
   */
  readonly postWithRetry: INotificationHttp["post"];
}

/** Effect service posting Notification payloads for Convex actions. */
export class NotificationHttp extends Context.Service<NotificationHttp, INotificationHttp>()(
  "huia/NotificationHttp",
) {}

/**
 * Builds `NotificationHttp` on `HttpClient`: redirects are errors, each attempt has 10 seconds to
 * answer, a Discord webhook token never reaches a span, and every response is released when its
 * request ends.
 */
export const makeNotificationHttp = Effect.gen(function* () {
  const client = (yield* HttpClient.HttpClient).pipe(
    HttpClient.withScope,
    HttpClient.transform((response) =>
      Effect.provideService(response, FetchHttpClient.RequestInit, { redirect: "error" }),
    ),
    withRedactedUrlSpans(redactDiscordWebhookToken),
    HttpClient.filterStatusOk,
    HttpClient.timeout(`${HTTP_TIMEOUT_SECONDS} seconds`),
  );

  const retryingClient = client.pipe(
    HttpClient.retryTransient({
      retryOn: "errors-only",
      while: isRetriedFailure,
      schedule: RETRY_BACKOFF.pipe(
        Schedule.while(({ input }: Schedule.InputMetadata<HttpClientError.HttpClientError>) =>
          isRetriedFailure(input),
        ),
        Schedule.while(HttpClient.retryAfterAtMost(RETRY_AFTER_MAX)),
      ),
      times: RETRIES,
    }),
  );

  const postWith =
    (sender: typeof client) =>
    (url: string, payload: NotificationPayload, provider: NotificationHttpProvider) =>
      sender
        .execute(
          HttpClientRequest.post(url).pipe(
            HttpClientRequest.bodyText(JSON.stringify(payload), "application/json"),
          ),
        )
        .pipe(
          Effect.asVoid,
          failNotificationRequest(provider),
          Effect.scoped,
          Effect.withSpan("NotificationHttp.post", { attributes: { provider } }),
        );

  return NotificationHttp.of({
    post: postWith(client),
    postWithRetry: postWith(retryingClient),
  });
});

/** `NotificationHttp` Layer built by `makeNotificationHttp`; it needs an `HttpClient`. */
export const notificationHttpLayerWithoutDependencies = Layer.effect(
  NotificationHttp,
  makeNotificationHttp,
);

/** Production `NotificationHttp` Layer on the outbound `HttpClient`. */
export const notificationHttpLayer = notificationHttpLayerWithoutDependencies.pipe(
  Layer.provide(outboundHttpClientLayer),
);

/** `NotificationHttp` Layer whose providers accept every payload, with no network. */
export const notificationHttpTestLayer = Layer.succeed(NotificationHttp, {
  post: () => Effect.void,
  postWithRetry: () => Effect.void,
});
