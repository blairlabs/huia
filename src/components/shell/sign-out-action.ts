import { Result } from "effect";
import { replayShellEntrance } from "@/components/shell/shell-entered";
import { signOut } from "@/lib/auth-client";
import { showSignOutFailure } from "@/lib/sign-out";

/** Signs the user out for the shell's Sign out controls, replaying the shell entrance on success and otherwise telling the user it did not happen. */
export async function signOutFromShell(): Promise<void> {
  const outcome = await signOut();

  if (Result.isSuccess(outcome)) {
    replayShellEntrance();

    return;
  }

  showSignOutFailure(outcome.failure);
}
