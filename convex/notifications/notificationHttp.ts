import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Data from "effect/Data";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Match from "effect/Match";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Ref from "effect/Ref";
import * as Result from "effect/Result";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import {
  FetchHttpClient,
  Headers,
  HttpClient,
  HttpClientError,
  HttpClientRequest,
  HttpClientResponse,
} from "effect/http";
import type { Id } from "@/convex/_generated/dataModel";
import {
  outboundHttpClientLayer,
  outboundHttpFailure,
  readCappedText,
  withRedactedUrlSpans,
} from "@/convex/lib/outboundHttp";
import type { OutboundHttpFailure } from "@/convex/lib/outboundHttp";
import { casesHandled, shouldNeverHappen } from "@/shared/defects";
import { emailSuppressionFailureReason } from "@/shared/email-suppression";
import type { EmailSuppressionReason } from "@/shared/email-suppression";
import type { NotificationFailure } from "@/shared/notification-failure";
import type { DiscordWebhookPayload } from "@/shared/notification-discord";
import type { PushoverMessage } from "@/shared/notification-pushover";

/** JSON request body sent to external HTTP Notification channels (Discord webhooks or Pushover). */
export type NotificationPayload = DiscordWebhookPayload | PushoverMessage;

/** External HTTP service that receives a Notification payload. */
export type NotificationHttpProvider = "Discord" | "Pushover";

const HTTP_TIMEOUT_SECONDS = 10;

/** Budget for each attempt to get response headers and read a failure body. */
const HTTP_TIMEOUT = Duration.seconds(HTTP_TIMEOUT_SECONDS);

const FAILURE_BODY_MAX_BYTES = 16_384;

/** Waits 2 seconds before the second attempt and 10 seconds before the third: `2 s × 5^n`, up to `RETRIES`. */
const RETRY_BACKOFF = Schedule.exponential("2 seconds", 5);

/** Retries after the first attempt, so a delivery makes three attempts in all. */
const RETRIES = 2;

/** Longest provider retry delay honoured; a longer wait is not retried. */
const RETRY_AFTER_MAX_SECONDS = 60;

/** Failure returned when a Notification provider times out or the connection fails, leaving delivery unconfirmed. It keeps no transport cause, because a cause's message can carry the Discord webhook URL. */
export class NotificationUnreachableError extends Data.TaggedError("NotificationUnreachableError")<{
  readonly operation: "postNotificationJson";
  readonly reason: "Timeout" | "NetworkError";
  readonly provider: NotificationHttpProvider;
  readonly message: string;
}> {}

/** Failure returned when a Notification provider answers with an unsuccessful HTTP status: 429 (`RateLimited`), 5xx (`ServerError`) or any other (`Rejected`). */
export class NotificationHttpStatusError extends Data.TaggedError("NotificationHttpStatusError")<{
  readonly operation: "postNotificationJson";
  readonly reason: "RateLimited" | "ServerError" | "Rejected";
  readonly provider: NotificationHttpProvider;
  readonly status: number;
  /** When the attempt failed, in Unix milliseconds. A cancelled retry returns this failure later. */
  readonly failedAt: number;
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
    NotificationEmailSuppressedError: ({ suppression }): NotificationFailure => ({
      reason: emailSuppressionFailureReason(suppression),
    }),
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

const decodeRetryAfterBody = Schema.decodeUnknownOption(
  // eslint-disable-next-line effecttsgo/schema-number -- a number too large for JSON reads as Infinity, which retryAfterSeconds caps like any other long wait.
  Schema.fromJsonString(Schema.Struct({ retry_after: Schema.Number })),
);

/**
 * Seconds the provider asks to wait: a positive `Retry-After` header, else Discord's `retry_after`
 * body field. Fractions round up, and a wait over the cap reads as one second over it.
 */
function retryAfterSeconds(
  header: string | undefined,
  text: string,
  now: number,
): Option.Option<number> {
  const headerSeconds = Result.match(Headers.parseRetryAfter(header ?? ""), {
    onSuccess: (retryAfter) => Duration.toSeconds(Headers.retryAfterDelay(retryAfter, now)),
    onFailure: () => Number(header),
  });

  return Option.some(headerSeconds).pipe(
    Option.filter((seconds) => seconds > 0),
    Option.orElse(() =>
      decodeRetryAfterBody(text).pipe(
        Option.map((body) => body.retry_after),
        Option.filter((seconds) => seconds > 0),
      ),
    ),
    Option.map((seconds) => Math.min(Math.ceil(seconds), RETRY_AFTER_MAX_SECONDS + 1)),
  );
}

/** Reads a failure body as text; one that cannot be read within `budget` or is too large reads as empty. */
function readFailureText(
  response: HttpClientResponse.HttpClientResponse,
  budget: Duration.Duration,
): Effect.Effect<string> {
  return readCappedText(response, FAILURE_BODY_MAX_BYTES).pipe(
    Effect.timeout(budget),
    Effect.catchTags({
      HttpClientError: () => Effect.succeed(""),
      ResponseBodyTooLargeError: () => Effect.succeed(""),
      TimeoutError: () => Effect.succeed(""),
    }),
  );
}

function httpFailureReason(status: number): NotificationHttpStatusError["reason"] {
  if (status === 429) return "RateLimited";

  return status >= 500 ? "ServerError" : "Rejected";
}

type AttemptFailure = Pick<NotificationHttpStatusError, "detail" | "failedAt">;

function notificationHttpStatusError(
  provider: NotificationHttpProvider,
  status: number,
  { detail, failedAt }: AttemptFailure,
): NotificationHttpStatusError {
  return new NotificationHttpStatusError({
    operation: "postNotificationJson",
    reason: httpFailureReason(status),
    provider,
    status,
    failedAt,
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

/** Translates a request's last failure. A status failure carries the detail and time its attempt recorded. */
function failNotificationRequest(
  provider: NotificationHttpProvider,
  attemptFailures: WeakMap<HttpClientResponse.HttpClientResponse, AttemptFailure>,
) {
  return <A, R>(
    request: Effect.Effect<A, HttpClientError.HttpClientError, R>,
  ): Effect.Effect<A, NotificationHttpError, R> =>
    request.pipe(
      Effect.catchReason(
        "HttpClientError",
        "StatusCodeError",
        ({ response }) =>
          Effect.fail(
            notificationHttpStatusError(
              provider,
              response.status,
              attemptFailures.get(response) ??
                shouldNeverHappen("Notification attempt failed without a recorded failure"),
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

/** Failure that ends a retry loop because the delivery is no longer wanted; `failure` is the last attempt's. */
class RetryUnwantedError extends Data.TaggedError("RetryUnwantedError")<{
  readonly failure: HttpClientError.HttpClientError;
}> {}

/** Whether a failure is one a delivery retries: HTTP 429 or any 5xx, never another status, an unreachable provider or an unwanted delivery. */
function isRetriedFailure(error: HttpClientError.HttpClientError | RetryUnwantedError): boolean {
  if (!Predicate.isTagged(error, "HttpClientError")) return false;

  const { reason } = error;

  if (!Predicate.isTagged(reason, "StatusCodeError")) return false;

  const { status } = reason.response;

  return status === 429 || status >= 500;
}

function notificationRequest(url: string, payload: NotificationPayload) {
  return HttpClientRequest.post(url).pipe(
    HttpClientRequest.bodyText(JSON.stringify(payload), "application/json"),
  );
}

const DISCORD_WEBHOOK_TOKEN = /(?<=\/webhooks\/\d+\/)[^/?#]+/;

/** Replaces a Discord webhook token, the last segment of a webhook URL's path, with `REDACTED`. */
function redactDiscordWebhookToken(url: string): string {
  return url.replace(DISCORD_WEBHOOK_TOKEN, "REDACTED");
}

/** Replaces the token of the Discord webhook at `url` wherever provider text repeats it. */
function redactEchoedWebhookToken(text: string, url: string): string {
  const [token] = DISCORD_WEBHOOK_TOKEN.exec(url) ?? [];

  return token === undefined ? text : text.replaceAll(token, "REDACTED");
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
   * or after the provider's `Retry-After` or `retry_after` when it is longer and at most 60 seconds.
   * After each wait it runs `stillWanted`, and stops when that answers `false`.
   *
   * @returns Success when an attempt is accepted, or the last attempt's failure.
   */
  readonly postWithRetry: (
    url: string,
    payload: NotificationPayload,
    provider: NotificationHttpProvider,
    stillWanted: Effect.Effect<boolean>,
  ) => Effect.Effect<void, NotificationHttpError>;
}

/** Effect service posting Notification payloads for Convex actions. */
export class NotificationHttp extends Context.Service<NotificationHttp, INotificationHttp>()(
  "huia/NotificationHttp",
) {}

/**
 * Builds `NotificationHttp` on `HttpClient`. Redirects are errors, and a Discord webhook token
 * never reaches a span. Each attempt has 10 seconds to answer and read a failure body, and its
 * response is released when the attempt ends, before any backoff.
 */
const makeNotificationHttp = Effect.gen(function* () {
  const attemptFailures = new WeakMap<HttpClientResponse.HttpClientResponse, AttemptFailure>();

  const client = (yield* HttpClient.HttpClient).pipe(
    HttpClient.withScope,
    HttpClient.transform((response) =>
      Effect.provideService(response, FetchHttpClient.RequestInit, { redirect: "error" }),
    ),
    withRedactedUrlSpans(redactDiscordWebhookToken),
    HttpClient.filterStatusOk,
    HttpClient.timeout(HTTP_TIMEOUT),
    HttpClient.transformResponse((attempt) =>
      Effect.gen(function* () {
        const startedAt = yield* Clock.currentTimeMillis;

        return yield* attempt.pipe(
          Effect.catchReason("HttpClientError", "StatusCodeError", ({ request, response }) =>
            Effect.gen(function* () {
              const elapsed = (yield* Clock.currentTimeMillis) - startedAt;

              const budget = Duration.millis(
                Math.max(0, Duration.toMillis(HTTP_TIMEOUT) - elapsed),
              );

              const text = yield* readFailureText(response, budget);
              const detail = failureDetail(text);

              const failedAt = yield* Clock.currentTimeMillis;
              const wait = retryAfterSeconds(response.headers["retry-after"], text, failedAt);

              const summary = HttpClientResponse.fromWeb(
                request,
                new Response(null, {
                  status: response.status,
                  headers: Option.match(wait, {
                    onNone: () => ({}),
                    onSome: (seconds) => ({ "retry-after": String(seconds) }),
                  }),
                }),
              );

              attemptFailures.set(summary, {
                detail: detail === null ? null : redactEchoedWebhookToken(detail, request.url),
                failedAt,
              });

              return yield* new HttpClientError.HttpClientError({
                reason: new HttpClientError.StatusCodeError({ request, response: summary }),
              });
            }),
          ),
        );
      }).pipe(Effect.scoped),
    ),
  );

  const post = (
    sender: HttpClient.HttpClient.With<HttpClientError.HttpClientError>,
    ...[url, payload, provider]: Parameters<INotificationHttp["post"]>
  ) =>
    sender
      .execute(notificationRequest(url, payload))
      .pipe(
        Effect.asVoid,
        failNotificationRequest(provider, attemptFailures),
        Effect.withSpan("NotificationHttp.post", { attributes: { provider } }),
      );

  return NotificationHttp.of({
    post: (url, payload, provider) => post(client, url, payload, provider),
    postWithRetry: Effect.fnUntraced(function* (url, payload, provider, stillWanted) {
      const lastFailure = yield* Ref.make(Option.none<HttpClientError.HttpClientError>());

      const retryingClient = client.pipe(
        HttpClient.transformResponse((attempt) =>
          Effect.gen(function* () {
            const last = yield* Ref.get(lastFailure);

            if (Option.isSome(last) && !(yield* stillWanted)) {
              return yield* new RetryUnwantedError({ failure: last.value });
            }

            return yield* attempt.pipe(
              Effect.tapError((error) => Ref.set(lastFailure, Option.some(error))),
            );
          }),
        ),
        HttpClient.retryTransient({
          retryOn: "errors-only",
          while: isRetriedFailure,
          schedule: RETRY_BACKOFF.pipe(
            Schedule.upTo({ times: RETRIES }),
            Schedule.while(
              ({
                input,
              }: Schedule.InputMetadata<HttpClientError.HttpClientError | RetryUnwantedError>) =>
                isRetriedFailure(input),
            ),
            Schedule.while(HttpClient.retryAfterAtMost(Duration.seconds(RETRY_AFTER_MAX_SECONDS))),
          ),
        }),
        HttpClient.catchTag("RetryUnwantedError", ({ failure }) => Effect.fail(failure)),
      );

      yield* post(retryingClient, url, payload, provider);
    }),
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
