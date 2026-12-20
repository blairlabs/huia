import { Data, Result } from "effect";
import { ConnectionFailed, CONNECTION_FAILED_MESSAGE } from "@/lib/connection";
import { reportUnexpectedError } from "@/lib/error-tracking";
import { toast } from "@/lib/toast";
import { casesHandled } from "@/shared/defects";

/** Expected failure when signing out does not end the session: `Unreachable` when the request cannot reach Huia, `Rejected` when it fails otherwise, `ServerRefused` when the server answers with an error. */
export class SignOutError extends Data.TaggedError("SignOutError")<{
  readonly operation: "signOut";
  readonly reason: "Unreachable" | "Rejected" | "ServerRefused";
  readonly status: number | undefined;
  readonly message: string;
  readonly cause: unknown;
}> {}

type SignOutClient = {
  signOut: () => Promise<{ error: { status: number } | null }>;
};

/**
 * Asks the auth client to end the session, translating both a rejected request and an error
 * response (which the client returns instead of throwing).
 *
 * @returns Success when the session ended, or fails with `SignOutError`.
 */
export async function requestSignOut(
  client: SignOutClient,
): Promise<Result.Result<void, SignOutError>> {
  try {
    const { error } = await client.signOut();

    if (error === null) return Result.void;

    return Result.fail(
      new SignOutError({
        operation: "signOut",
        reason: "ServerRefused",
        status: error.status,
        message: "The server did not end the session. Try signing out again.",
        cause: error,
      }),
    );
  } catch (cause) {
    const unreachable = cause instanceof ConnectionFailed;

    return Result.fail(
      new SignOutError({
        operation: "signOut",
        reason: unreachable ? "Unreachable" : "Rejected",
        status: undefined,
        message: unreachable
          ? "The sign out request could not reach Huia. Check your connection and try again."
          : "The sign out request failed before the session ended. Try signing out again.",
        cause,
      }),
    );
  }
}

/** Tells the person that signing out did not happen, reporting the failure unless the request could not reach Huia. */
export function showSignOutFailure(error: SignOutError): void {
  switch (error.reason) {
    case "Unreachable":
      toast.error(CONNECTION_FAILED_MESSAGE);
      break;
    case "Rejected":
    case "ServerRefused":
      reportUnexpectedError(error);
      toast.error("Could not sign out. Try again.");
      break;
    default:
      casesHandled(error.reason);
  }
}
