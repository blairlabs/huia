import { z } from "zod";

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
export function isUserFacingConvexError(cause: unknown) {
  return getConvexErrorData(cause) !== null || getConvexErrorMessage(cause) !== null;
}

export function getUserErrorMessage(cause: unknown, fallback: string) {
  const convexData = getConvexErrorData(cause);

  if (convexData) return convexData;

  const convexMessage = getConvexErrorMessage(cause);

  if (convexMessage) return convexMessage;

  return fallback;
}

function getConvexErrorData(cause: unknown) {
  const payload = errorWithData(cause);
  const parsed = payload === null ? null : z.string().safeParse(payload.data);

  return parsed?.success ? trimNonEmptyString(parsed.data) : null;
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
