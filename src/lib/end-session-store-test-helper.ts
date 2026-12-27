import { vi } from "vite-plus/test";
import { shouldNeverHappen } from "@/shared/defects";

/**
 * Ends Better Auth's session store at once, after a page with `AppAuthProvider` has unmounted. The
 * store otherwise ends in a timer a second later, which throws if the test file's window has gone.
 * That timer starts when the last listener leaves, so one listener comes and goes on a fake clock.
 */
export async function endSessionStore(): Promise<void> {
  const { authClient } = await import("@/lib/auth-client");
  const { session } = authClient.$store.atoms;

  if (!session) return shouldNeverHappen("Better Auth's client has no session store.");

  vi.useFakeTimers({ toFake: ["setTimeout"] });

  try {
    const stopListening = session.listen(() => {});
    stopListening();
    vi.runOnlyPendingTimers();
  } finally {
    vi.useRealTimers();
  }
}
