import { Data, Result } from "effect";

/** Expected failure when signing out does not end the session: `Rejected` when the request itself fails, `ServerRefused` when the server answers with an error. */
export class SignOutError extends Data.TaggedError("SignOutError")<{
  readonly operation: "signOut";
  readonly reason: "Rejected" | "ServerRefused";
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
    return Result.fail(
      new SignOutError({
        operation: "signOut",
        reason: "Rejected",
        status: undefined,
        message: "The sign out request failed. Check your connection and try again.",
        cause,
      }),
    );
  }
}
