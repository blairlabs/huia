import { ConvexError } from "convex/values";
import { Array as Arr, Cause, Effect, Layer, Logger, Predicate, Result } from "effect";
import type { LogLevel as EffectLogLevel } from "effect";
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
import { errorLogFields } from "@/shared/error-log-fields";
import { isLogValue } from "@/shared/log-line";
import type { LogFields, LogLevel, LogValue } from "@/shared/log-line";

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

const convexLogLevels: Record<EffectLogLevel.LogLevel, LogLevel> = {
  Fatal: "error",
  Error: "error",
  Warn: "warn",
  Info: "info",
  Debug: "info",
  Trace: "info",
  All: "info",
  None: "info",
};

/**
 * Writes each `Effect.log*` call through `writeLog`. The compiler cannot check that call's fields, so
 * an error or a `Cause` is reduced to `errorLogFields`, and a field that is not a `LogValue` is replaced.
 */
const convexLogger = Logger.make<unknown, void>(({ cause, logLevel, message }) => {
  const text: string[] = [];

  const fields: Record<string, LogValue> =
    cause.reasons.length > 0 ? { ...errorLogFields(Cause.squash(cause)) } : {};

  for (const part of Arr.ensure(message)) {
    if (part instanceof Error) Object.assign(fields, errorLogFields(part));
    else if (Predicate.isObjectOrArray(part)) {
      for (const [name, value] of Object.entries<unknown>(part)) {
        fields[name] = isLogValue(value)
          ? value
          : "[not logged: pass primitives, or errorLogFields for an error]";
      }
    } else text.push(String(part));
  }

  writeLog(convexLogLevels[logLevel], text.join(" "), fields);
});

/** Layer of `ActionServices` and the JSON logger; `Effect.provide` builds it afresh on each run. */
const actionLayer: Layer.Layer<ActionServices> = Layer.mergeAll(
  placeSearchLayerWithoutDependencies,
  allowlistClientLayerWithoutDependencies,
  notificationHttpLayerWithoutDependencies,
  resendApiLayerWithoutDependencies,
  Logger.layer([convexLogger]),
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
 * @returns The program's value, or `answer`'s value for a typed failure.
 * @throws {ConvexError} When `answer` returns one for a typed failure.
 * @throws Rejects unchanged with the defect when the program dies. A finalizer that dies turns a
 * typed failure into a defect too, so that failure is neither logged nor answered.
 */
export async function runConvexAction<A, E extends ActionFailure>(
  program: Effect.Effect<A, E, ActionServices>,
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

  if (Result.isSuccess(outcome)) return outcome.success;

  const answered = answer(outcome.failure);

  if (answered instanceof ConvexError) throw answered;

  return answered;
}
