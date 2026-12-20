import { useRef } from "react";
import { isUserFacingConvexError } from "@/lib/errors";

type PendingTestSend = { id: string; snapshot: string };

/**
 * Track the id of one test send button click, so a retry after an uncertain failure reuses it and
 * the server sends at most once per click.
 */
export function useTestSendId() {
  const pending = useRef<PendingTestSend | null>(null);

  return {
    /** Return the pending id when `snapshot` (what is being sent) is unchanged, otherwise mint a new one. */
    begin(snapshot: string): string {
      if (pending.current?.snapshot !== snapshot) {
        pending.current = { id: crypto.randomUUID(), snapshot };
      }

      return pending.current.id;
    },
    /** Forget the id after the server answered, so the next click is a new test. */
    succeeded() {
      pending.current = null;
    },
    /** Forget the id after the server refused the send; keep it when the reply was lost, so a retry replays the same click. */
    failed(cause: unknown) {
      if (isUserFacingConvexError(cause)) pending.current = null;
    },
  };
}
