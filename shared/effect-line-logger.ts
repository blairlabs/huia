import { Array as Arr, Cause, Logger, Predicate } from "effect";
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

/**
 * Builds the layer of the logger that writes each `Effect.log*` call as one log line through `write`. The compiler
 * cannot check that call's fields, so an error or a `Cause` is reduced to `errorLogFields`, and a field
 * that is not a `LogValue` is replaced.
 */
export function lineLoggerLayer(
  write: (level: LogLevel, message: string, fields: LogFields) => void,
): Layer.Layer<never> {
  const lineLogger = Logger.make<unknown, void>(({ cause, logLevel, message }) => {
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

    write(lineLevels[logLevel], text.join(" "), fields);
  });

  return Logger.layer([lineLogger]);
}
