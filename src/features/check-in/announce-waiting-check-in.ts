import { Effect } from "effect";
import { toastManager } from "@/components/ui/toast";

/** A check-in to announce: `key` is the same for repeats of one ticket, and `attendeeName` is left out when only a scanned code is known. */
type WaitingCheckIn = { readonly key: string; readonly attendeeName?: string };

const WAITING_TOAST_ID = "waiting-check-ins";
const waiting = new Set<WaitingCheckIn>();

function askBeforeLeaving(event: BeforeUnloadEvent) {
  event.preventDefault();
}

function showWaiting() {
  const tickets = [...new Map([...waiting].map((checkIn) => [checkIn.key, checkIn])).values()];
  const names = tickets.flatMap(({ attendeeName }) => attendeeName ?? []);

  if (tickets.length === 0) {
    window.removeEventListener("beforeunload", askBeforeLeaving);
    toastManager.close(WAITING_TOAST_ID);

    return;
  }

  window.addEventListener("beforeunload", askBeforeLeaving);

  const including = tickets.length > 1 && names.length > 0 ? `Including ${names.join(", ")}. ` : "";

  toastManager.add({
    id: WAITING_TOAST_ID,
    type: "loading",
    title:
      tickets.length > 1
        ? `${tickets.length} tickets aren't checked in yet`
        : `${names[0] ?? "Scanned ticket"} isn't checked in yet`,
    description: `${including}Waiting for the connection. Keep this page open.`,
  });
}

/**
 * Runs a check-in, and if it is still unanswered after a second, says so until it is. All waiting
 * check-ins share one toast, because stacked toasts hide each other, and leaving the page meanwhile
 * asks first: a check-in made with no connection is lost with the page, and Convex's own warning
 * counts only requests it has sent.
 *
 * @returns The check-in's own success or failure, unchanged.
 */
export function announceWaitingCheckIn<A, E>(
  checkIn: Effect.Effect<A, E>,
  details: WaitingCheckIn,
): Effect.Effect<A, E> {
  const announcement = Effect.acquireRelease(
    Effect.sync(() => {
      waiting.add(details);
      showWaiting();
    }),
    () =>
      Effect.sync(() => {
        waiting.delete(details);
        showWaiting();
      }),
  );

  return announcement.pipe(
    Effect.delay("1 second"),
    Effect.forkScoped,
    Effect.andThen(checkIn),
    Effect.scoped,
  );
}
