import { formatLogLine } from "@/shared/log-line";
import type { LogFields, LogLevel } from "@/shared/log-line";

/**
 * Writes one JSON log line to the Convex logs. Use it in queries, mutations and code outside Effect;
 * an Effect program run by `runConvexAction` logs with `Effect.logError`, `Effect.logWarning` or
 * `Effect.logInfo` instead, which write the same shape.
 */
export function writeLog(level: LogLevel, message: string, fields: LogFields = {}): void {
  console[level](formatLogLine(level, message, fields));
}
