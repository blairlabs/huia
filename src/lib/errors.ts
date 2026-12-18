import { isNotFound, isRedirect } from "@tanstack/react-router";
import { z } from "zod";
import { convexErrorMessageSchema, extractConvexErrorMessage } from "@/shared/convex-error";

const CONVEX_FUNCTION = /\[CONVEX [AMQ]\(([^)\s]+)\)\]/;

type ErrorWithData = {
  data?: unknown;
  message?: unknown;
};

/** Returns `true` when `cause` carries structured Convex validation/error data or an extractable `Uncaught ConvexError:` message. */
export function isUserFacingConvexError(cause: unknown) {
  return getConvexErrorData(cause) !== null || getConvexErrorMessage(cause) !== null;
}

/** Returns `true` when `cause` is neither a user-facing Convex error nor a router `notFound` or `redirect` control-flow error. */
export function isUnexpectedError(cause: unknown): boolean {
  return !isUserFacingConvexError(cause) && !isNotFound(cause) && !isRedirect(cause);
}

/** Extracts the `[CONVEX ...]` function identifier from an `Error` message, or `undefined` if `cause` is not a matching Convex error. */
export function convexFunctionName(cause: unknown): string | undefined {
  return cause instanceof Error ? CONVEX_FUNCTION.exec(cause.message)?.[1] : undefined;
}

/** Returns the user-facing Convex error message from `cause`, falling back to `fallback` when none can be extracted. */
export function getUserErrorMessage(cause: unknown, fallback: string) {
  const convexData = getConvexErrorData(cause);

  if (convexData) return convexData;

  const convexMessage = getConvexErrorMessage(cause);

  if (convexMessage) return convexMessage;

  return fallback;
}

function getConvexErrorData(cause: unknown) {
  const payload = errorWithData(cause);
  const parsed = payload === null ? null : convexErrorMessageSchema.safeParse(payload.data);

  return parsed?.success ? parsed.data : null;
}

function getConvexErrorMessage(cause: unknown) {
  const payload = errorWithData(cause);
  const parsed = payload === null ? null : z.string().safeParse(payload.message);

  return parsed?.success ? trimNonEmptyString(extractConvexErrorMessage(parsed.data)) : null;
}

function errorWithData(cause: unknown): ErrorWithData | null {
  return isErrorWithData(cause) ? cause : null;
}

function isErrorWithData(cause: unknown): cause is ErrorWithData {
  return typeof cause === "object" && cause !== null;
}

function trimNonEmptyString(value: string | null) {
  const message = value?.trim() ?? "";

  return message || null;
}
