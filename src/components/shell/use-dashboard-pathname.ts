import { useRouterState } from "@tanstack/react-router";
import type { RouterState } from "@tanstack/react-router";
import { DASHBOARD_PATH } from "@/components/shell/dashboard-sections";

function isDashboardPathname(pathname: string) {
  const path = pathname.replace(/\/+$/u, "");

  return path === DASHBOARD_PATH || path.startsWith(`${DASHBOARD_PATH}/`);
}

/** Returns `true` when the router is mid-transition between two distinct committed and target dashboard pathnames. */
export function pendingDashboardNavigation({ isLoading, location, matches }: RouterState) {
  const committed = matches.at(-1)?.pathname;

  if (!isLoading || !committed || committed === location.pathname) return false;

  return isDashboardPathname(committed) && isDashboardPathname(location.pathname);
}

/** Returns the active dashboard pathname, keeping the committed route pathname during pending dashboard-to-dashboard navigations. */
export function useDashboardPathname() {
  return useRouterState({
    select: (state) =>
      pendingDashboardNavigation(state)
        ? (state.matches.at(-1)?.pathname ?? state.location.pathname)
        : state.location.pathname,
  });
}
