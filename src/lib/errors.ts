const CONVEX_ERROR_MARKER = "Uncaught ConvexError:";
// Text Convex appends after the message: an inline trailer, or a stack line.
const CONVEX_ERROR_INLINE_TRAILERS = [" at handler ", " Called by client"];

/** The message after `Uncaught ConvexError:`, cut at the first trailer. Not trimmed. */
function extractConvexErrorMessage(text: string) {
  let start = text.indexOf(CONVEX_ERROR_MARKER);
  while (start > 0 && !/\s/.test(text[start - 1] ?? "")) {
    start = text.indexOf(CONVEX_ERROR_MARKER, start + 1);
  }
  if (start === -1) return null;

  const body = text.slice(start + CONVEX_ERROR_MARKER.length);
  const inlineEnds = CONVEX_ERROR_INLINE_TRAILERS.map((trailer) => body.indexOf(trailer));
  const end = [...inlineEnds, indexOfStackLine(body)].filter((index) => index !== -1);
  return end.length > 0 ? body.slice(0, Math.min(...end)) : body;
}

/** Offset of the line break before the first line that starts with `at `, or -1. */
function indexOfStackLine(text: string) {
  let offset = 0;
  for (const line of text.split("\n")) {
    if (offset > 0 && line.trimStart().startsWith("at ")) return offset - 1;
    offset += line.length + 1;
  }
  return -1;
}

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

  return trimNonEmptyString(extractConvexErrorMessage(error.message));
}

function isErrorWithData(error: unknown): error is ErrorWithData {
  return typeof error === "object" && error !== null;
}

function trimNonEmptyString(value: unknown) {
  if (typeof value !== "string") return null;

  const message = value.trim();
  return message || null;
}
