const CONVEX_ERROR_MESSAGE =
  /(?:^|\s)Uncaught ConvexError:\s*([\s\S]*?)(?:\n\s*at | at handler | Called by client|$)/;

type ErrorWithData = {
  data?: unknown;
  message?: unknown;
};

/** Whether the error carries a Convex message written for the user, such as an access denial. */
export function isUserFacingConvexError(error: unknown) {
  return getConvexErrorData(error) !== null || getConvexErrorMessage(error) !== null;
}

export function getUserErrorMessage(error: unknown, fallback: string) {
  const convexData = getConvexErrorData(error);
  if (convexData) return convexData;

  const convexMessage = getConvexErrorMessage(error);
  if (convexMessage) return convexMessage;

  return fallback;
}

function getConvexErrorData(error: unknown) {
  return isErrorWithData(error) ? trimNonEmptyString(error.data) : null;
}

function getConvexErrorMessage(error: unknown) {
  if (!isErrorWithData(error) || typeof error.message !== "string") return null;

  return trimNonEmptyString(CONVEX_ERROR_MESSAGE.exec(error.message)?.[1]);
}

function isErrorWithData(error: unknown): error is ErrorWithData {
  return typeof error === "object" && error !== null;
}

function trimNonEmptyString(value: unknown) {
  if (typeof value !== "string") return null;

  const message = value.trim();
  return message || null;
}
