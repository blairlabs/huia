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

/** Longest error message, and longest stack, that a log line keeps. Convex cuts a line at 32,768 bytes, which would break its JSON. */
const MAX_MESSAGE_LENGTH = 1000;
const MAX_STACK_LENGTH = 3000;

/** Longest text that is scrubbed, because the time to search for addresses grows with the square of a long unbroken run. */
const MAX_SCRUBBED_LENGTH = 10_000;

function safeText(text: string, maxLength: number): string {
  const scrubbed = scrubText(text.slice(0, MAX_SCRUBBED_LENGTH));

  return scrubbed.length > maxLength ? `${scrubbed.slice(0, maxLength)}…` : scrubbed;
}

/** Returns the frames of an error's stack without the message, which the stack repeats and which may be long. */
function stackFrames(error: Error): string {
  const stack = error.stack ?? "";

  return stack.slice(Math.max(stack.indexOf("\n    at "), 0)).trim();
}

function errorCode(error: Error): string | number | null {
  const code = "code" in error ? error.code : null;

  return Predicate.isString(code) || Predicate.isNumber(code) ? code : null;
}

/**
 * Turns an unknown error into log fields that are safe to write, with email addresses, Ticket tokens
 * and URL query strings replaced as in the browser's Sentry reports, and long text cut.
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
        Predicate.isString(cause)
          ? safeText(cause, MAX_MESSAGE_LENGTH)
          : "A value that is not an Error was thrown",
      ],
    };
  }

  const codes = chain.map(errorCode);

  return {
    errorNames: chain.map((error) => error.name),
    errorMessages: chain.map((error) => safeText(error.message, MAX_MESSAGE_LENGTH)),
    errorCodes: codes.some((code) => code !== null) ? codes : undefined,
    errorStacks: chain.map((error) => safeText(stackFrames(error), MAX_STACK_LENGTH)),
  };
}
