import { ConnectionFailed, CONNECTION_FAILED_MESSAGE } from "@/lib/connection";
import { reportUnexpectedError } from "@/lib/error-tracking";

const SIGN_IN_ERRORS = new Map([
  ["INVALID_EMAIL_OR_PASSWORD", "That email and password don't match an account."],
  [
    "account_not_linked",
    "Your single sign-on account has no verified email, so it can't sign in to an existing account.",
  ],
]);

/** Sign-in error copy for a Better Auth error `code` or HTTP `status`, falling back to a generic retry message. */
export function signInErrorMessage(code: string | undefined, status: number | undefined): string {
  if (status === 429) return "Too many attempts. Wait a minute, then try again.";

  return (code ? SIGN_IN_ERRORS.get(code) : undefined) ?? "Could not sign you in. Try again.";
}

/** Sign-in error copy for a rejected sign-in request, reporting the rejection unless it could not reach Huia. */
export function signInRejectedMessage(cause: unknown): string {
  if (cause instanceof ConnectionFailed) return CONNECTION_FAILED_MESSAGE;

  reportUnexpectedError(cause);

  return signInErrorMessage(undefined, undefined);
}
