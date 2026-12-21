import type { ConnectionState } from "convex/browser";
import type { ConvexReactClient } from "convex/react";

/**
 * Time in milliseconds the Convex WebSocket must stay down before the app says it is reconnecting.
 *
 * The client's first retry comes after about a second, so a blip reconnects before this.
 */
export const RECONNECTING_NOTICE_DELAY_MS = 3000;

/** Part of `ConvexReactClient` the reconnecting store reads. */
export type ConvexConnectionSource = Pick<
  ConvexReactClient,
  "connectionState" | "subscribeToConnectionState"
>;

/** Source for `useSyncExternalStore` that is `true` while the reconnecting notice should show. */
export interface ConvexReconnectingStore {
  /** Subscribes to notice changes; the first subscriber starts listening to the client and the last one stops. */
  readonly subscribe: (onChange: () => void) => () => void;
  /** Returns whether the reconnecting notice should show now. */
  readonly getSnapshot: () => boolean;
}

function isConvexReconnecting(state: ConnectionState): boolean {
  return state.hasEverConnected && !state.isWebSocketConnected;
}

/**
 * Creates a store that turns the Convex connection state into the reconnecting notice.
 *
 * The notice shows once the WebSocket has been down for `delayMs` after the first connection, and clears as
 * soon as it is back. Creating the store has no side effects: it listens to the client only while subscribed.
 *
 * @param source - The Convex client whose connection state drives the notice.
 * @param delayMs - How long a disconnection must last before the notice shows.
 * @returns A store for `useSyncExternalStore`.
 */
export function createConvexReconnectingStore(
  source: ConvexConnectionSource,
  delayMs: number,
): ConvexReconnectingStore {
  const listeners = new Set<() => void>();
  let isNoticeShown = false;
  let noticeTimer: ReturnType<typeof setTimeout> | undefined;
  let unsubscribeSource: (() => void) | undefined;

  function cancelNoticeTimer() {
    clearTimeout(noticeTimer);
    noticeTimer = undefined;
  }

  function setNoticeShown(next: boolean) {
    if (next === isNoticeShown) return;

    isNoticeShown = next;

    for (const listener of listeners) listener();
  }

  function onConnectionState(state: ConnectionState) {
    if (!isConvexReconnecting(state)) {
      cancelNoticeTimer();
      setNoticeShown(false);

      return;
    }

    if (isNoticeShown || noticeTimer !== undefined) return;

    noticeTimer = setTimeout(() => {
      noticeTimer = undefined;
      setNoticeShown(true);
    }, delayMs);
  }

  return {
    subscribe(onChange) {
      listeners.add(onChange);

      if (listeners.size === 1) {
        unsubscribeSource = source.subscribeToConnectionState(onConnectionState);
        onConnectionState(source.connectionState());
      }

      return () => {
        listeners.delete(onChange);

        if (listeners.size > 0) return;

        unsubscribeSource?.();
        unsubscribeSource = undefined;
        cancelNoticeTimer();
        isNoticeShown = false;
      };
    },
    getSnapshot: () => isNoticeShown,
  };
}
