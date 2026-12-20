import { useRef } from "react";
import { isUserFacingConvexError } from "@/lib/errors";

type PendingSendAttempt = { id: string; snapshot: string };

/**
 * Tracks the id of one send button click, so a retry after an uncertain failure reuses it and the
 * server acts at most once per click.
 *
 * A caller whose server records a failed outcome against the id (the Campaign and Notification
 * test sends) calls `failed` so the next click is new. The ticket page's "Email my ticket" never
 * calls `failed`: its server keeps no failure against the id, so a retry after any failure reuses
 * the reservation, and Resend dedupes the email if it was delivered.
 */
export function useSendAttemptId() {
  const pending = useRef<PendingSendAttempt | null>(null);

  return {
    /** Return the pending id when `snapshot` (what is being sent) is unchanged, otherwise mint a new one. */
    begin(snapshot: string): string {
      if (pending.current?.snapshot !== snapshot) {
        pending.current = { id: crypto.randomUUID(), snapshot };
      }

      return pending.current.id;
    },
    /** Forget the id after the server answered, so the next click is a new send. */
    succeeded() {
      pending.current = null;
    },
    /** Forget the id after the server refused the send; keep it when the reply was lost, so a retry replays the same click. */
    failed(cause: unknown) {
      if (isUserFacingConvexError(cause)) pending.current = null;
    },
  };
}
