import { Effect } from "effect";
import { toastManager } from "@/components/ui/toast";

const WAITING_TOAST_ID = "waiting-check-ins";
let waiting = 0;

function askBeforeLeaving(event: BeforeUnloadEvent) {
  event.preventDefault();
}

function startWaiting(attendeeName: string | undefined) {
  waiting += 1;
  window.addEventListener("beforeunload", askBeforeLeaving);

  const checkIn = attendeeName ? `${attendeeName}'s check-in` : "This scan";

  toastManager.add({
    id: WAITING_TOAST_ID,
    type: "loading",
    title:
      waiting > 1
        ? "Some check-ins haven't gone through yet"
        : `${checkIn} hasn't gone through yet`,
    description: "Waiting for the connection. Keep Huia open.",
  });
}

function stopWaiting() {
  waiting -= 1;

  if (waiting > 0) return;

  window.removeEventListener("beforeunload", askBeforeLeaving);
  toastManager.close(WAITING_TOAST_ID);
}

/**
 * Runs a check-in, and if it is still unanswered after a second, says so until it is. All waiting
 * check-ins share one toast, because stacked toasts hide each other, and closing or reloading the
 * page meanwhile asks first: a check-in made with no connection is lost with the page, and Convex's
 * own warning counts only requests it has sent. Moving around the app loses nothing.
 *
 * @returns The check-in's own success or failure, unchanged.
 */
export function announceWaitingCheckIn<A, E>(
  checkIn: Effect.Effect<A, E>,
  attendeeName?: string,
): Effect.Effect<A, E> {
  return Effect.acquireRelease(
    Effect.sync(() => startWaiting(attendeeName)),
    () => Effect.sync(stopWaiting),
  ).pipe(Effect.delay("1 second"), Effect.forkScoped, Effect.andThen(checkIn), Effect.scoped);
}
