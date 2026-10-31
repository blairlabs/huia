import { z } from "zod";

const CONVEX_ERROR_MARKER = "Uncaught ConvexError:";

const CONVEX_ERROR_INLINE_TRAILERS = [" at handler ", " Called by client"];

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

const convexErrorDataSchema = z.union([
  z.string(),
  z
    .object({ ZodError: z.array(z.object({ message: z.string() })).min(1) })
    .transform(({ ZodError: [first] }) => first?.message ?? ""),
]);

function getConvexErrorData(cause: unknown) {
  const payload = errorWithData(cause);
  const parsed = payload === null ? null : convexErrorDataSchema.safeParse(payload.data);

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
