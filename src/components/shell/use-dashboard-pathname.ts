import { useRouterState, type RouterState } from "@tanstack/react-router";

export function pendingEventPage({ isLoading, location, matches }: RouterState) {
  const committed = matches.at(-1)?.pathname;

  if (!isLoading || !committed || committed === location.pathname) return undefined;

  return adminEventPageLabel(location.pathname);
}

export function adminEventPageLabel(pathname: string) {
  const eventPage = /^\/dashboard\/events\/[^/]+(?:\/(participants|payments))?\/?$/u.exec(pathname);

  if (!eventPage) return undefined;

  if (eventPage[1] === "participants") return "Participants";

  if (eventPage[1] === "payments") return "Payments";

  return "Overview";
}

export function useDashboardPathname() {
  return useRouterState({
    select: (state) =>
      pendingEventPage(state)
        ? (state.matches.at(-1)?.pathname ?? state.location.pathname)
        : state.location.pathname,
  });
}
