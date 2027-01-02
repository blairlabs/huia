import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import { Headers, HttpClient, HttpClientError, HttpClientRequest } from "effect/http";
import type { HttpClientResponse } from "effect/http";
import { env } from "@/convex/_generated/server";
import type { OutboundHttpFailure } from "@/convex/lib/outboundHttp";
import { outboundHttpFailure, readCappedText } from "@/convex/lib/outboundHttp";
import {
  EmailConfigError,
  ResendProviderRejectedError,
  ResendProviderUnavailableError,
} from "@/convex/lib/resendErrors";
import { parseJson } from "@/shared/json";
import type { LogFields } from "@/shared/log-line";

const RESEND_EMAILS_URL = "https://api.resend.com/emails";

const RESEND_SEND_ATTEMPTS = 4;

/** First retry delay; each later retry waits twice as long (1 s, 2 s, 4 s). */
const RESEND_RETRY_BASE = "1 second";

/** Longest `Retry-After` waited out inside one send. An action must not sit through a longer one: it holds a job slot, and stops after ten minutes. */
const RESEND_LONGEST_WAIT = "10 seconds";

const RESEND_RESPONSE_BODY_TIMEOUT = "1 second";

/** Largest Resend response body read; a send answer or error is well under a kilobyte. */
const RESEND_RESPONSE_MAX_BYTES = 64 * 1024;

/** Email body posted to Resend's send endpoint, in Resend's field names. */
export type ResendEmailPayload = {
  from: string;
  to: string[];
  reply_to?: string[];
  subject: string;
  html: string;
  attachments: { filename: string; content_type: string; content: string }[];
};

/** Typed failures returned by `ResendApi.sendEmail`. */
export type ResendApiError =
  | EmailConfigError
  | ResendProviderRejectedError
  | ResendProviderUnavailableError;

/**
 * A Resend response body as read: its text, or why it could not be read within the cap and timeout.
 * The failure is classified, because a raw `HttpClientError` holds the request, with its API key and email body.
 */
type ResendResponseBody = Result.Result<string, OutboundHttpFailure>;

const decodeResendSendResponse = Schema.decodeUnknownOption(Schema.Struct({ id: Schema.String }));

const decodeInvalidIdempotentRequest = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Struct({ name: Schema.Literal("invalid_idempotent_request") })),
);

function readResendResponseBody(
  response: HttpClientResponse.HttpClientResponse,
): Effect.Effect<ResendResponseBody> {
  return readCappedText(response, RESEND_RESPONSE_MAX_BYTES).pipe(
    Effect.timeout(RESEND_RESPONSE_BODY_TIMEOUT),
    Effect.catch((cause) => Effect.flip(outboundHttpFailure(cause))),
    Effect.result,
  );
}

/** A response body's text, or why it could not be read, kept as a failure's `cause`. */
function bodyCause(body: ResendResponseBody): string | OutboundHttpFailure {
  return Result.merge(body);
}

function isInvalidIdempotentRequest(body: ResendResponseBody): boolean {
  return Result.isSuccess(body) && Option.isSome(decodeInvalidIdempotentRequest(body.success));
}

function isRetryableResendStatus(status: number): boolean {
  return status === 409 || status === 429 || status >= 500;
}

function unavailableReasonForStatus(status: number): "Conflict" | "RateLimited" | "ServerError" {
  if (status === 409) return "Conflict";

  if (status === 429) return "RateLimited";

  return "ServerError";
}

function retryableStatusError(
  response: HttpClientResponse.HttpClientResponse,
  body?: ResendResponseBody,
): HttpClientError.HttpClientError {
  return new HttpClientError.HttpClientError({
    reason: new HttpClientError.StatusCodeError({
      request: response.request,
      response,
      cause: body && bodyCause(body),
    }),
  });
}

/**
 * Passes a 2xx response on, fails a retryable status (409, 429, 5xx) as a `StatusCodeError` that
 * keeps its `Retry-After`, and fails any other status, or a 409 for a different email under the same
 * idempotency key, as `ResendProviderRejectedError`.
 */
function classifyResendResponse(
  response: HttpClientResponse.HttpClientResponse,
  idempotencyKey: string,
): Effect.Effect<
  HttpClientResponse.HttpClientResponse,
  HttpClientError.HttpClientError | ResendProviderRejectedError
> {
  const { status } = response;

  if (status >= 200 && status < 300) return Effect.succeed(response);

  if (status === 429 || status >= 500) return Effect.fail(retryableStatusError(response));

  return readResendResponseBody(response).pipe(
    Effect.flatMap((body) => Effect.fail(rejectedOrConflictError(response, body, idempotencyKey))),
  );
}

/** A 409 not caused by a different email under the same key is a retryable conflict; any other status is a rejection. */
function rejectedOrConflictError(
  response: HttpClientResponse.HttpClientResponse,
  body: ResendResponseBody,
  idempotencyKey: string,
): HttpClientError.HttpClientError | ResendProviderRejectedError {
  const { status } = response;

  if (status === 409 && !isInvalidIdempotentRequest(body)) {
    return retryableStatusError(response, body);
  }

  return status === 409
    ? new ResendProviderRejectedError({
        operation: "postEmailToResend",
        reason: "Rejected",
        status,
        idempotencyKey,
        message:
          "Email could not be sent because Resend already received a different email with the same idempotency key (HTTP 409 invalid_idempotent_request). Check delivery status instead of retrying.",
        cause: bodyCause(body),
      })
    : new ResendProviderRejectedError({
        operation: "postEmailToResend",
        reason: "Rejected",
        status,
        idempotencyKey,
        message: `Email could not be sent because Resend rejected the request (HTTP ${status}). Verify the email payload and Resend configuration before retrying.`,
        cause: bodyCause(body),
      });
}

function isRetryableStatusError(
  error: HttpClientError.HttpClientError | ResendProviderRejectedError,
): boolean {
  return (
    HttpClientError.isHttpClientError(error) &&
    Predicate.isTagged(error.reason, "StatusCodeError") &&
    isRetryableResendStatus(error.reason.response.status)
  );
}

/** Reads how long a response's `Retry-After` header asks to wait, or `undefined` when it has none that can be read. */
function retryAfterMs(
  response: HttpClientResponse.HttpClientResponse,
): Effect.Effect<number | undefined> {
  const header = response.headers["retry-after"];
  const parsed = header === undefined ? null : Headers.parseRetryAfter(header);

  if (!parsed || Result.isFailure(parsed)) return Effect.undefined;

  return Effect.map(Clock.currentTimeMillis, (now) =>
    Duration.toMillis(Headers.retryAfterDelay(parsed.success, now)),
  );
}

/**
 * Translates the error left after the last attempt: a retryable status, or a request that could
 * not reach Resend. With no request timeout and no body read inside the client, a transport error
 * is the only other reason left.
 */
function failUnavailable(
  error: HttpClientError.HttpClientError,
  idempotencyKey: string,
): Effect.Effect<never, ResendProviderUnavailableError> {
  const { reason } = error;

  if (Predicate.isTagged(reason, "StatusCodeError")) {
    const { status } = reason.response;
    const unavailableReason = unavailableReasonForStatus(status);

    const cause =
      reason.cause === undefined
        ? readResendResponseBody(reason.response).pipe(Effect.map(bodyCause))
        : Effect.succeed(reason.cause);

    return Effect.all([cause, retryAfterMs(reason.response)]).pipe(
      Effect.flatMap(([statusCause, waitMs]) =>
        Effect.fail(
          new ResendProviderUnavailableError({
            operation: "postEmailToResend",
            reason: unavailableReason,
            status,
            idempotencyKey,
            retryAfterMs: waitMs,
            message: `Email could not be sent because Resend returned HTTP ${status} (${unavailableReason}) after retrying. Check delivery status or retry shortly.`,
            cause: statusCause,
          }),
        ),
      ),
    );
  }

  return outboundHttpFailure(error).pipe(
    Effect.flatMap((failure) =>
      Effect.fail(
        new ResendProviderUnavailableError({
          operation: "postEmailToResend",
          reason: "NetworkError",
          idempotencyKey,
          message:
            "Email could not be sent because Resend could not be reached after retrying. Check delivery status or retry shortly.",
          cause: "cause" in failure ? failure.cause : undefined,
        }),
      ),
    ),
  );
}

function warnUnreadableAcceptedResponse(
  reason: "UnreadableBody" | "InvalidJson" | "UnexpectedPayload",
  status: number,
  idempotencyKey: string,
): Effect.Effect<undefined> {
  return Effect.logWarning("Resend accepted the email but its response could not be read", {
    operation: "postEmailToResend",
    reason,
    status,
    idempotencyKey,
  } satisfies LogFields).pipe(Effect.as(undefined));
}

/** Reads Resend's email ID from an accepted response, or warns and returns `undefined` when it cannot. */
function acceptedResendEmailId(
  response: HttpClientResponse.HttpClientResponse,
  idempotencyKey: string,
): Effect.Effect<string | undefined> {
  return readResendResponseBody(response).pipe(
    Effect.flatMap((body) => {
      if (Result.isFailure(body)) {
        return warnUnreadableAcceptedResponse("UnreadableBody", response.status, idempotencyKey);
      }

      const parsedJson = parseJson(body.success);

      if (Result.isFailure(parsedJson)) {
        return warnUnreadableAcceptedResponse("InvalidJson", response.status, idempotencyKey);
      }

      const sent = decodeResendSendResponse(parsedJson.success);

      if (Option.isNone(sent)) {
        return warnUnreadableAcceptedResponse("UnexpectedPayload", response.status, idempotencyKey);
      }

      return Effect.succeed(sent.value.id);
    }),
  );
}

/** Resend's REST API, for sends the `@convex-dev/resend` component cannot make. */
export interface IResendApi {
  /**
   * Posts an email to Resend, retrying a network error, 409, 429 or 5xx up to four attempts in all
   * with the same `Idempotency-Key`, waiting 1 s, 2 s and 4 s, or up to 10 s when `Retry-After` asks. A longer `Retry-After` ends the send, which reports it.
   *
   * @returns Resend's email ID, or `undefined` when Resend accepted the email but its response could not be read; `EmailConfigError` when no API key is configured, `ResendProviderRejectedError` when Resend rejects the request or the idempotency key was used for a different email, or `ResendProviderUnavailableError` when Resend is unreachable, rate-limited, or returns a conflict or server error after retries.
   * @throws Dies when the request cannot be built (an invalid URL or body), which the fixed URL and JSON payload rule out.
   */
  readonly sendEmail: (
    payload: ResendEmailPayload,
    idempotencyKey: string,
  ) => Effect.Effect<string | undefined, ResendApiError>;
}

/** Effect service wrapping Resend's send endpoint for Convex actions. */
export class ResendApi extends Context.Service<ResendApi, IResendApi>()("huia/ResendApi") {}

/**
 * `ResendApi` Layer on `HttpClient`. A missing `RESEND_API_KEY` does not fail the build: it is each
 * send's `EmailConfigError`, so the layer can join every action's layer. Each send is scoped, so
 * every attempt's response is released when the send ends.
 */
export const resendApiLayerWithoutDependencies = Layer.effect(
  ResendApi,
  Effect.gen(function* () {
    const client = (yield* HttpClient.HttpClient).pipe(HttpClient.withScope);

    const apiKey = yield* Effect.sync(() =>
      env.RESEND_API_KEY ? Redacted.make(env.RESEND_API_KEY) : undefined,
    );

    return ResendApi.of({
      sendEmail: Effect.fn("ResendApi.sendEmail")(function* (
        payload: ResendEmailPayload,
        idempotencyKey: string,
      ) {
        if (apiKey === undefined) {
          return yield* new EmailConfigError({
            operation: "postEmailToResend",
            reason: "TransportNotConfigured",
            message:
              "Email could not be sent because email delivery is not configured. Configure email delivery and retry.",
          });
        }

        const request = HttpClientRequest.post(RESEND_EMAILS_URL).pipe(
          HttpClientRequest.bearerToken(apiKey),
          HttpClientRequest.setHeader("Idempotency-Key", idempotencyKey),
          HttpClientRequest.bodyJsonUnsafe(payload),
        );

        const response = yield* client.pipe(
          HttpClient.transformResponse(
            Effect.flatMap((sent) => classifyResendResponse(sent, idempotencyKey)),
          ),
          HttpClient.retryTransient({
            retryOn: "errors-only",
            times: RESEND_SEND_ATTEMPTS - 1,
            schedule: Schedule.exponential(RESEND_RETRY_BASE).pipe(
              Schedule.while(HttpClient.retryAfterAtMost(RESEND_LONGEST_WAIT)),
            ),
            while: isRetryableStatusError,
          }),
          (resend) => resend.execute(request),
          Effect.catchTag("HttpClientError", (error) => failUnavailable(error, idempotencyKey)),
        );

        return yield* acceptedResendEmailId(response, idempotencyKey);
      }, Effect.scoped),
    });
  }),
);

/** `ResendApi` Layer that accepts every email with no network, answering an email ID made from its idempotency key. */
export const resendApiTestLayer = Layer.succeed(ResendApi, {
  sendEmail: (_payload, idempotencyKey) => Effect.succeed(`test-email-${idempotencyKey}`),
});
