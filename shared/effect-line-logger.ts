import * as Arr from "effect/Array";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Logger from "effect/Logger";
import * as Predicate from "effect/Predicate";
import * as References from "effect/References";
import type { Layer, LogLevel as EffectLogLevel } from "effect";
import { errorLogFields } from "@/shared/error-log-fields";
import { isLogValue } from "@/shared/log-line";
import type { LogFields, LogLevel, LogValue } from "@/shared/log-line";

const lineLevels: Record<EffectLogLevel.LogLevel, LogLevel> = {
  Fatal: "error",
  Error: "error",
  Warn: "warn",
  Info: "info",
  Debug: "info",
  Trace: "info",
  All: "info",
  None: "info",
};

const NOT_LOGGED = "[not logged: pass primitives, or errorLogFields for an error]";

function assignLogFields(
  fields: Record<string, LogValue>,
  entries: readonly (readonly [name: string, value: unknown])[],
): void {
  for (const [name, value] of entries) fields[name] = isLogValue(value) ? value : NOT_LOGGED;
}

/**
 * Adds `fields` to every log line `program` writes, so an ID is named once for a whole action or
 * route. A field passed to a log call replaces an annotation of the same name.
 */
export function annotateLogFields(
  fields: LogFields,
): <A, E, R>(program: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R> {
  return Effect.annotateLogs(fields);
}

/**
 * Builds the layer of the logger that writes each `Effect.log*` call as one log line through `write`. The compiler
 * cannot check that call's fields, so an error or a `Cause` is reduced to `errorLogFields`, and a field
 * that is not a `LogValue` is replaced.
 */
export function lineLoggerLayer(
  write: (level: LogLevel, message: string, fields: LogFields) => void,
): Layer.Layer<never> {
  const lineLogger = Logger.make<unknown, void>(({ cause, fiber, logLevel, message }) => {
    const text: string[] = [];
    const fields: Record<string, LogValue> = {};

    assignLogFields(fields, Object.entries(fiber.getRef(References.CurrentLogAnnotations)));

    if (cause.reasons.length > 0) Object.assign(fields, errorLogFields(Cause.squash(cause)));

    for (const part of Arr.ensure(message)) {
      if (part instanceof Error) Object.assign(fields, errorLogFields(part));
      else if (Predicate.isObjectOrArray(part)) {
        assignLogFields(fields, Object.entries<unknown>(part));
      } else text.push(String(part));
    }

    write(lineLevels[logLevel], text.join(" "), fields);
  });

  return Logger.layer([lineLogger]);
}
