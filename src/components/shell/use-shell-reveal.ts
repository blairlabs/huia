import { useQueryClient } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

const REVEAL_TIMEOUT_MS = 1200;

function observeQueryCacheIdle(queryClient: QueryClient, onIdle: () => void) {
  let timer = 0;
  let frame = 0;

  const scheduleIdleCheck = (turnsLeft: number) => {
    timer = window.setTimeout(() => {
      if (queryClient.isFetching() !== 0) return;

      if (turnsLeft > 1) {
        scheduleIdleCheck(turnsLeft - 1);

        return;
      }

      frame = requestAnimationFrame(() => {
        if (queryClient.isFetching() === 0) onIdle();
      });
    }, 0);
  };

  const check = () => {
    window.clearTimeout(timer);
    cancelAnimationFrame(frame);

    if (queryClient.isFetching() === 0) scheduleIdleCheck(2);
  };

  const unsubscribe = queryClient.getQueryCache().subscribe(check);
  check();

  return () => {
    window.clearTimeout(timer);
    cancelAnimationFrame(frame);
    unsubscribe();
  };
}

/**
 * Defers revealing the dashboard shell until `isOrgReady` is `true` and active queries settle, or a fallback timeout elapses.
 *
 * @param isWaiting - When `false`, reveals immediately on mount.
 * @param isOrgReady - Enables observing TanStack Query cache idleness once the Organisation context is ready.
 * @returns `true` when the shell should be revealed.
 */
export function useShellReveal(isWaiting: boolean, isOrgReady: boolean) {
  const queryClient = useQueryClient();
  const [isReady, setIsReady] = useState(!isWaiting);

  useEffect(() => {
    if (isReady) return;

    const timer = window.setTimeout(() => setIsReady(true), REVEAL_TIMEOUT_MS);

    return () => window.clearTimeout(timer);
  }, [isReady]);

  useEffect(() => {
    if (isReady || !isOrgReady) return;

    return observeQueryCacheIdle(queryClient, () => setIsReady(true));
  }, [isReady, isOrgReady, queryClient]);

  return isReady;
}
