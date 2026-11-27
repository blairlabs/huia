import { useRouterState, type RouterState } from "@tanstack/react-router";
import { DASHBOARD_PATH } from "@/components/shell/dashboard-sections";

function isDashboardPathname(pathname: string) {
  const path = pathname.replace(/\/+$/u, "");

  return path === DASHBOARD_PATH || path.startsWith(`${DASHBOARD_PATH}/`);
}

export function pendingDashboardNavigation({ isLoading, location, matches }: RouterState) {
  const committed = matches.at(-1)?.pathname;

  if (!isLoading || !committed || committed === location.pathname) return false;

  return isDashboardPathname(committed) && isDashboardPathname(location.pathname);
}

export function useDashboardPathname() {
  return useRouterState({
    select: (state) =>
      pendingDashboardNavigation(state)
        ? (state.matches.at(-1)?.pathname ?? state.location.pathname)
        : state.location.pathname,
  });
}
