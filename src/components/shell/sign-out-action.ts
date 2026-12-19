import { Result } from "effect";
import { replayShellEntrance } from "@/components/shell/shell-entered";
import { signOut } from "@/lib/auth-client";
import { reportUnexpectedError } from "@/lib/error-tracking";
import { toast } from "@/lib/toast";

/** Signs the user out for the shell's Sign out controls, replaying the shell entrance on success and otherwise reporting the failure and telling the user it did not happen. */
export async function signOutFromShell(): Promise<void> {
  const outcome = await signOut();

  if (Result.isSuccess(outcome)) {
    replayShellEntrance();

    return;
  }

  reportUnexpectedError(outcome.failure);
  toast.error("Could not sign out. Try again.");
}
