import { convexQuery } from "@convex-dev/react-query";
import type { QueryExecuteOptions, QueryKey } from "@tanstack/react-query";
import { api } from "@/convex/_generated/api";
import { dashboardRedirectForAccess } from "@/components/shell/dashboard-route-guard";
import { organizationQuery, type OrgDoc } from "@/lib/convex-queries";
import type { RouterContext } from "@/lib/router-context";
import type { CurrentAccess } from "@/shared/permissions";

const accessQuery = convexQuery(api.memberships.current);
const LOAD_TIMEOUT_MS = 8000;

/** Loader inputs passed to {@link loadDashboardRoute}, including the router context, target pathname, and route abort controller. */
export type DashboardLoadArgs = {
  context: RouterContext;
  location: { pathname: string };
  abortController: AbortController;
};

/** Executes a TanStack Query inside a dashboard route load while recording its query key for timeout cancellation and session cleanup. */
export type DashboardQueryFn = <TData, TKey extends QueryKey>(
  options: QueryExecuteOptions<TData, Error, TData, TData, TKey>,
) => Promise<TData>;

/** Starts a dashboard load session on `context` and returns a cleanup callback that aborts in-flight loads and removes cached queries loaded during that session. */
export function startDashboardLoads(context: RouterContext) {
  const session = new AbortController();
  const loadedFunctions = new Set<unknown>();
  context.dashboardLoads.session = session.signal;
  context.dashboardLoads.loadedFunctions = loadedFunctions;

  return () => {
    delete context.dashboardLoads.session;
    delete context.dashboardLoads.loadedFunctions;
    session.abort();

    if (loadedFunctions.size > 0) {
      context.queryClient.removeQueries({
        predicate: ({ queryKey }) =>
          queryKey[0] === "convexQuery" && loadedFunctions.has(queryKey[1]),
      });
    }
  };
}

/** Preloads queries for an active Membership's dashboard route, returning early without a `startDashboardLoads` session or if redirected or aborted, and failing after cancelling inactive queries if the 8-second deadline expires. */
export async function loadDashboardRoute(
  { context, location, abortController }: DashboardLoadArgs,
  run: (tools: {
    query: DashboardQueryFn;
    access: CurrentAccess;
    stop: AbortSignal;
  }) => Promise<void>,
) {
  const { queryClient, dashboardLoads } = context;
  const access = queryClient.getQueryData<CurrentAccess>(accessQuery.queryKey);
  const org = queryClient.getQueryData<OrgDoc | null>(organizationQuery().queryKey);
  const session = dashboardLoads.session;
  const loadedFunctions = dashboardLoads.loadedFunctions;

  if (
    !session ||
    session.aborted ||
    abortController.signal.aborted ||
    access?.kind !== "member" ||
    dashboardRedirectForAccess(location.pathname, access, org)
  ) {
    return;
  }

  const cancelled = AbortSignal.any([session, abortController.signal]);
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), LOAD_TIMEOUT_MS);
  const stop = AbortSignal.any([cancelled, deadline.signal]);
  const keys: QueryKey[] = [];
  let onAbort: (() => void) | undefined;

  function query<TData, TKey extends QueryKey>(
    options: QueryExecuteOptions<TData, Error, TData, TData, TKey>,
  ) {
    keys.push(options.queryKey);

    if (options.queryKey[0] === "convexQuery") loadedFunctions?.add(options.queryKey[1]);

    return queryClient.query(options);
  }

  try {
    await Promise.race([
      run({ query, access, stop }),
      new Promise<void>((resolve) => {
        onAbort = () => resolve();
        stop.addEventListener("abort", onAbort, { once: true });
      }),
    ]);

    if (deadline.signal.aborted && !cancelled.aborted) {
      await Promise.all(
        keys.map((queryKey) =>
          queryClient.cancelQueries({ queryKey, exact: true, type: "inactive" }),
        ),
      );

      throw new Error("Dashboard page load timed out");
    }
  } finally {
    clearTimeout(timer);

    if (onAbort) stop.removeEventListener("abort", onAbort);
  }
}
