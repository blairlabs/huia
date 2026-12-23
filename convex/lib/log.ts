import { formatLogLine } from "@/shared/log-line";
import type { LogFields, LogLevel } from "@/shared/log-line";

/**
 * Wraps a line in an object that Convex stores as the line itself.
 *
 * Convex inspects each console argument before storing it, which would quote and escape a string and
 * break its JSON. An object's own inspection result is stored as it is: Node actions call the
 * `nodejs.util.inspect.custom` method and every other function calls `inspect`.
 */
function verbatim(line: string) {
  const print = () => line;

  return { inspect: print, [Symbol.for("nodejs.util.inspect.custom")]: print };
}

/** Convex cuts a line at 32,768 bytes, which would break its JSON. */
const MAX_LINE_BYTES = 32_000;

/** Formats a line, leaving out the error stacks when it would be too long for Convex. */
function formatConvexLine(level: LogLevel, message: string, fields: LogFields): string {
  const line = formatLogLine(level, message, fields);

  if (new TextEncoder().encode(line).length <= MAX_LINE_BYTES) return line;

  return formatLogLine(level, message, { ...fields, errorStacks: undefined });
}

/**
 * Writes one JSON log line to the Convex logs. Use it in queries, mutations and code outside Effect;
 * an Effect program run by `runConvexAction` logs with `Effect.logError`, `Effect.logWarning` or
 * `Effect.logInfo` instead, which write the same shape.
 */
export function writeLog(level: LogLevel, message: string, fields: LogFields = {}): void {
  console[level](verbatim(formatConvexLine(level, message, fields)));
}

/** Writes one `info` line with how many rows of each kind a scheduled sweep handled, or nothing when every count is 0. */
export function logSweep(message: string, counts: Readonly<Record<string, number>>): void {
  if (Object.values(counts).some((count) => count > 0)) writeLog("info", message, counts);
}
