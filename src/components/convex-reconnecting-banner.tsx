import { useSyncExternalStore } from "react";
import { Banner } from "@/components/ui/banner";
import { Spinner } from "@/components/ui/spinner";
import { convex } from "@/lib/convex";
import {
  RECONNECTING_NOTICE_DELAY_MS,
  createConvexReconnectingStore,
} from "@/lib/convex-reconnecting";

const convexReconnecting = createConvexReconnectingStore(convex, RECONNECTING_NOTICE_DELAY_MS);

function isNotReconnectingOnServer(): boolean {
  return false;
}

/**
 * Shows a banner over every page, dialogs included, while the Convex WebSocket is reconnecting.
 *
 * The live region stays mounted so the notice is announced when it appears; the explicit `aria-live`
 * keeps Base UI's modal `aria-hidden` off it.
 */
export function ConvexReconnectingBanner() {
  const isReconnecting = useSyncExternalStore(
    convexReconnecting.subscribe,
    convexReconnecting.getSnapshot,
    isNotReconnectingOnServer,
  );

  return (
    <output aria-live="polite" className="pointer-events-none fixed inset-x-0 top-0 z-60">
      {isReconnecting ? (
        <Banner className="pointer-events-auto pt-[calc(env(safe-area-inset-top)+--spacing(1.5))] motion-safe:animate-[reduced-fade-in_200ms_var(--ease-out)]">
          <Spinner aria-hidden className="motion-reduce:animate-none" />
          Connection lost. Reconnecting…
        </Banner>
      ) : null}
    </output>
  );
}
