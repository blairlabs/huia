import { ConvexError } from "convex/values";
import { z } from "zod";

const CONVEX_ERROR_MARKER = "Uncaught ConvexError:";

const CONVEX_ERROR_INLINE_TRAILERS = [" at handler ", " Called by client"];

const convexValidationIssueSchema = z.object({
  path: z.array(z.union([z.string(), z.number()])),
  message: z.string(),
});

export type ConvexValidationIssue = z.infer<typeof convexValidationIssueSchema>;

export function convexValidationErrorData(issues: ConvexValidationIssue[]) {
  return { ZodError: issues };
}

export const convexErrorMessageSchema = z
  .union([
    z.string(),
    z
      .object({ ZodError: z.array(convexValidationIssueSchema).min(1) })
      .transform(({ ZodError: [first] }) => first?.message ?? ""),
  ])
  .transform((message) => message.trim())
  .pipe(z.string().min(1));

function indexOfStackLine(text: string): number {
  let offset = 0;

  for (const line of text.split("\n")) {
    if (offset > 0 && line.trimStart().startsWith("at ")) return offset - 1;
    offset += line.length + 1;
  }

  return -1;
}

export function extractConvexErrorMessage(text: string): string | null {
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

const errorPayloadSchema = z.object({
  data: z.unknown().optional(),
  message: z.string().optional(),
});

export function userFacingErrorMessage(cause: unknown, fallback: string): string {
  return convexErrorMessage(cause) ?? fallback;
}

export function convexErrorMessage(cause: unknown): string | null {
  if (cause instanceof ConvexError) {
    const parsed = convexErrorMessageSchema.safeParse(cause.data);

    if (parsed.success) return parsed.data;
  }

  const payload = errorPayloadSchema.safeParse(cause);

  if (payload.success) {
    const parsedData = convexErrorMessageSchema.safeParse(payload.data.data);

    if (parsedData.success) return parsedData.data;

    if (payload.data.message !== undefined) {
      const extracted = extractConvexErrorMessage(payload.data.message)?.trim();

      if (extracted) return extracted;
    }
  }

  return null;
}
