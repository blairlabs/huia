import { Predicate } from "effect";
import type { LogFields } from "@/shared/log-line";
import { scrubText } from "@/shared/scrub-text";

/** Maximum number of errors from one failure's `cause` chain that a log line lists. */
const MAX_LOGGED_ERRORS = 5;

/** Lists an error and the errors in its `cause` chain, outermost first. Empty when `cause` is not an `Error`. */
export function errorCauseChain(cause: unknown): Error[] {
  const chain: Error[] = [];

  for (
    let error = cause;
    error instanceof Error && chain.length < MAX_LOGGED_ERRORS;
    error = error.cause
  ) {
    chain.push(error);
  }

  return chain;
}

function errorCode(error: Error): string | number | null {
  const code = "code" in error ? error.code : null;

  return Predicate.isString(code) || Predicate.isNumber(code) ? code : null;
}

/**
 * Turns an unknown error into log fields that are safe to write, with email addresses, Ticket tokens
 * and URL query strings replaced as in the browser's Sentry reports.
 *
 * @returns `errorNames`, `errorMessages`, `errorCodes` and `errorStacks`. The same position in each
 * list describes the same error: the first is `cause` itself, and the rest are its `cause` chain.
 */
export function errorLogFields(cause: unknown): LogFields {
  const chain = errorCauseChain(cause);

  if (chain.length === 0) {
    return {
      errorNames: ["NonError"],
      errorMessages: [
        Predicate.isString(cause) ? scrubText(cause) : "A value that is not an Error was thrown",
      ],
    };
  }

  const codes = chain.map(errorCode);

  return {
    errorNames: chain.map((error) => error.name),
    errorMessages: chain.map((error) => scrubText(error.message)),
    errorCodes: codes.some((code) => code !== null) ? codes : undefined,
    errorStacks: chain.map((error) => scrubText(error.stack ?? "")),
  };
}
