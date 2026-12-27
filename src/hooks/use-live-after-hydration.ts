import { useSyncExternalStore } from "react";

const subscribeToNothing = () => () => {};

/**
 * Returns `live`, a server-rendered query's data, except while React hydrates the server's HTML. A
 * live update can arrive before that, so hydration reads `loaded`, the data the route's loader gave
 * the server render, and React then shows `live` if it differs.
 */
export function useLiveAfterHydration<T>(live: T, loaded: T): T {
  return useSyncExternalStore(
    subscribeToNothing,
    () => live,
    () => loaded,
  );
}
