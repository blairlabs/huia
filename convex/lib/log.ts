import { formatLogLine } from "@/shared/log-line";
import type { LogFields, LogLevel } from "@/shared/log-line";

/**
 * Convex inspects each console argument before storing it, which would quote and escape a string and
 * break its JSON. An object's own inspection result is stored as it is: Node actions call the
 * `nodejs.util.inspect.custom` method and every other function calls `inspect`.
 */
function verbatim(line: string) {
  const print = () => line;

  return { inspect: print, [Symbol.for("nodejs.util.inspect.custom")]: print };
}

/**
 * Writes one JSON log line to the Convex logs. Use it in queries, mutations and code outside Effect;
 * an Effect program run by `runConvexAction` logs with `Effect.logError`, `Effect.logWarning` or
 * `Effect.logInfo` instead, which write the same shape.
 */
export function writeLog(level: LogLevel, message: string, fields: LogFields = {}): void {
  console[level](verbatim(formatLogLine(level, message, fields)));
}
