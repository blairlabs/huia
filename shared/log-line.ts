type LogPrimitive = string | number | boolean | null | undefined;

/** A value a log field may hold. An `Error` or any other object goes through `errorLogFields`, or is logged as named primitives. */
export type LogValue = LogPrimitive | readonly LogPrimitive[];

/**
 * Named fields of one log line. `level` and `message` are taken by the line itself.
 *
 * Give every ID the same name in every file, such as `checkoutId` or `stripeSessionId`. Never put
 * personal details, tokens, secrets or request bodies in a field.
 */
export type LogFields = { readonly [name: string]: LogValue } & {
  readonly level?: never;
  readonly message?: never;
};

/**
 * How serious a log line is. `error`: someone has to act, or something was lost. `warn`: it failed,
 * but Huia retries or recovers. `info`: a rare event worth knowing about.
 */
export type LogLevel = "error" | "warn" | "info";

function isLogPrimitive(value: unknown): value is LogPrimitive {
  return value == null || ["string", "number", "boolean"].includes(typeof value);
}

/** Checks that a value may be logged as a field, for log calls whose fields the compiler cannot check. */
export function isLogValue(value: unknown): value is LogValue {
  return Array.isArray(value) ? value.every(isLogPrimitive) : isLogPrimitive(value);
}

/** Formats one log line: a JSON object with the level, the message and the named fields side by side. Undefined fields are left out. */
export function formatLogLine(level: LogLevel, message: string, fields: LogFields): string {
  return JSON.stringify(Object.assign({ level, message }, fields, { level, message }));
}
