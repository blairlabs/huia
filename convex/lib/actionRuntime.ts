import { ConvexError } from "convex/values";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Result from "effect/Result";
import type { HttpClient } from "effect/http";
import type { AllowlistClient } from "@/convex/lib/allowlistClient";
import { allowlistClientLayerWithoutDependencies } from "@/convex/lib/allowlistClient";
import { writeLog } from "@/convex/lib/log";
import { outboundHttpClientLayer } from "@/convex/lib/outboundHttp";
import type { PlaceSearch } from "@/convex/lib/placeSearch";
import { placeSearchLayerWithoutDependencies } from "@/convex/lib/placeSearch";
import type { ResendApi } from "@/convex/lib/resendApi";
import { resendApiLayerWithoutDependencies } from "@/convex/lib/resendApi";
import type { NotificationHttp } from "@/convex/notifications/notificationHttp";
import { notificationHttpLayerWithoutDependencies } from "@/convex/notifications/notificationHttp";
import { lineLoggerLayer } from "@/shared/effect-line-logger";
import type { LogFields } from "@/shared/log-line";

/**
 * Services every Convex action program may use. A service whose layer cannot fail to build joins
 * this union and `actionLayer`; one that reads required configuration when built, such as
 * `StripeClient`, is provided by its program, so its config error stays that program's failure.
 */
export type ActionServices =
  | HttpClient.HttpClient
  | PlaceSearch
  | AllowlistClient
  | NotificationHttp
  | ResendApi;

/** Layer of `ActionServices` and the JSON logger; `Effect.provide` builds it afresh on each run. */
const actionLayer: Layer.Layer<ActionServices> = Layer.mergeAll(
  placeSearchLayerWithoutDependencies,
  allowlistClientLayerWithoutDependencies,
  notificationHttpLayerWithoutDependencies,
  resendApiLayerWithoutDependencies,
  lineLoggerLayer(writeLog),
).pipe(Layer.provideMerge(outboundHttpClientLayer));

/**
 * Shape of a typed failure an action program may end with: a tagged error with an optional
 * operation, reason and HTTP status. A raw `HttpClientError`, whose `reason` is an object, does
 * not fit, so each service translates it to its own error first.
 */
export type ActionFailure = {
  readonly _tag: string;
  readonly operation?: string;
  readonly reason?: string;
  readonly status?: number;
};

/** Picks the fields of a typed failure that are safe to log; never its message, URLs or cause. */
function safeFailureFields({ _tag, operation, reason, status }: ActionFailure): LogFields {
  return { errorTag: _tag, operation, reason, status };
}

/**
 * Runs a Convex action's Effect program with `ActionServices`, logs each typed failure at warning
 * level with only `safeFailureFields`, and answers it with `answer`.
 *
 * A program answers a failure itself when it must not be logged here: a normal refusal, or a failure
 * it has already logged with its IDs. It succeeds with the same value or `ConvexError` that `answer`
 * would return.
 *
 * @returns The program's value, or `answer`'s value for a typed failure.
 * @throws {ConvexError} When the program succeeds with one, or `answer` returns one.
 * @throws Rejects unchanged with the defect when the program dies. A finalizer that dies turns a
 * typed failure into a defect too, so that failure is neither logged nor answered.
 */
export async function runConvexAction<A, E extends ActionFailure>(
  program: Effect.Effect<A | ConvexError<string>, E, ActionServices>,
  answer: (error: E) => A | ConvexError<string>,
): Promise<A> {
  const outcome = await Effect.runPromise(
    program.pipe(
      Effect.tapError((error) =>
        Effect.logWarning("Convex action failed", safeFailureFields(error)),
      ),
      Effect.result,
      Effect.provide(actionLayer),
    ),
  );

  const answered = Result.isSuccess(outcome) ? outcome.success : answer(outcome.failure);

  if (answered instanceof ConvexError) throw answered;

  return answered;
}
