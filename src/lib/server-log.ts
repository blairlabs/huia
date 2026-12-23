import { errorCauseChain, errorLogFields } from "@/shared/error-log-fields";
import { formatLogLine } from "@/shared/log-line";
import type { LogFields, LogLevel } from "@/shared/log-line";

/** The names Google Cloud reads from a JSON log line's `severity`, so Cloud Run can filter by it. */
const severities = {
  error: "ERROR",
  warn: "WARNING",
  info: "INFO",
} as const satisfies Record<LogLevel, string>;

const CONVEX_REQUEST_ID = /\[Request ID: ([\w-]{1,64})\]/;

/** Finds the Request ID in the text of a Convex error, or `undefined` when it has none. */
export function convexRequestId(errorText: string): string | undefined {
  return CONVEX_REQUEST_ID.exec(errorText)?.[1];
}

/**
 * Writes one JSON log line to the web server's output. `Effect.logError` and the other `Effect.log*`
 * calls write the same shape in a program run by `runServerRoute`.
 *
 * Name the request by its route pattern, such as `/t/$token`, and never by its URL: a path or query
 * string can hold a Ticket token or a credential.
 */
export function writeServerLog(level: LogLevel, message: string, fields: LogFields = {}): void {
  console[level](formatLogLine(level, message, { ...fields, severity: severities[level] }));
}

/**
 * Turns an unknown error into log fields that are safe to write: `errorLogFields`, with the
 * `convexRequestId` that finds the full error in the Convex logs when a Convex function failed.
 */
export function serverErrorFields(cause: unknown): LogFields {
  const requestId = errorCauseChain(cause)
    .map(({ message }) => convexRequestId(message))
    .find((id) => id !== undefined);

  return { convexRequestId: requestId, ...errorLogFields(cause) };
}
