import { z } from "zod";
import { ConnectionFailed, CONNECTION_FAILED_MESSAGE } from "@/lib/connection";
import { reportUnexpectedError } from "@/lib/error-tracking";

/** Readable parts of the OAuth provider's error response to a consent answer. */
export const consentErrorSchema = z.object({
  error_description: z.string().optional(),
  message: z.string().optional(),
});

/** Consent error copy from the OAuth provider's parsed error response, falling back to a generic retry message. */
export function consentErrorMessage(error: z.infer<typeof consentErrorSchema> | undefined): string {
  return error?.error_description ?? error?.message ?? "Could not record your answer. Try again.";
}

/** Consent error copy for a rejected consent request, reporting the rejection unless it could not reach Huia. */
export function consentRejectedMessage(cause: unknown): string {
  if (cause instanceof ConnectionFailed) return CONNECTION_FAILED_MESSAGE;

  reportUnexpectedError(cause);

  return consentErrorMessage(undefined);
}
