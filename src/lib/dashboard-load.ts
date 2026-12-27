import { convexQuery } from "@convex-dev/react-query";
import { getFunctionName } from "convex/server";
import type { FunctionReference } from "convex/server";
import { Data, Result } from "effect";
import type { QueryExecuteOptions, QueryKey } from "@tanstack/react-query";
import { api } from "@/convex/_generated/api";
import { dashboardRedirectForAccess } from "@/components/shell/dashboard-route-guard";
import { organizationQuery } from "@/lib/convex-queries";
import type { OrgDoc } from "@/lib/convex-queries";
import type { EarlyQuery, RouterContext } from "@/lib/router-context";
import type { CurrentAccess } from "@/shared/permissions";

const accessQuery = convexQuery(api.memberships.current);
const LOAD_TIMEOUT_MS = 8000;

/** Loader inputs passed to {@link loadDashboardRoute}, including the router context, target pathname, and route abort controller. */
export type DashboardLoadArgs = {
  context: RouterContext;
  location: { pathname: string };
  abortController: AbortController;
};

/** Query key of `convexQuery` options: the Convex query, which is its name at runtime, and its arguments, which the server render can send to the browser. */
type ConvexQueryKey = readonly ["convexQuery", FunctionReference<"query">, EarlyQuery["args"]];

/** Executes a TanStack Query inside a dashboard route load while recording its query key for timeout cancellation and session cleanup. */
export type DashboardQueryFn = <TData, TKey extends ConvexQueryKey>(
  options: QueryExecuteOptions<TData, Error, TData, TData, TKey>,
) => Promise<TData>;

/** Asks for everything a dashboard route shows, which `stop` interrupts between steps. */
type DashboardLoad = (tools: { query: DashboardQueryFn; stop: AbortSignal }) => Promise<void>;

/** Expected failure when a dashboard route's data does not finish loading before the load deadline. */
export class DashboardLoadTimeoutError extends Data.TaggedError("DashboardLoadTimeoutError")<{
  readonly operation: "loadDashboardRoute";
  readonly reason: "DeadlineExceeded";
  readonly pathname: string;
  readonly timeoutMs: number;
  readonly message: string;
}> {}

/** Starts a dashboard load session on `context` and returns a cleanup callback that aborts in-flight loads and removes cached queries loaded during that session. */
export function startDashboardLoads(
  context: Pick<RouterContext, "queryClient" | "dashboardLoads">,
) {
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

/**
 * Preloads queries for an active Membership's dashboard route, returning early without a
 * `startDashboardLoads` session or if redirected or aborted. The server render of a page that
 * carries a Convex token runs none of them: it lists what `run` asks for at once, for the browser
 * to ask as soon as it connects. There `run` never gets past its first queries, so only a failure
 * before them is waited for.
 *
 * @returns Success when loading finishes or is skipped, or fails with `DashboardLoadTimeoutError`
 * after cancelling inactive queries when the 8-second deadline expires.
 */
export async function attemptDashboardLoad(
  { context, location, abortController }: DashboardLoadArgs,
  run: DashboardLoad,
): Promise<Result.Result<void, DashboardLoadTimeoutError>> {
  const { queryClient, dashboardLoads, pageConvexToken, earlyQueries } = context;

  if (pageConvexToken.pending) {
    const list: DashboardQueryFn = ({ queryKey: [, listed, args] }) => {
      earlyQueries.push({ name: getFunctionName(listed), args });

      return new Promise(() => {});
    };

    await Promise.race([run({ query: list, stop: abortController.signal }), Promise.resolve()]);

    return Result.void;
  }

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
    return Result.void;
  }

  const cancelled = AbortSignal.any([session, abortController.signal]);
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), LOAD_TIMEOUT_MS);
  const stop = AbortSignal.any([cancelled, deadline.signal]);
  const keys: QueryKey[] = [];
  let onAbort: (() => void) | undefined;

  function query<TData, TKey extends ConvexQueryKey>(
    options: QueryExecuteOptions<TData, Error, TData, TData, TKey>,
  ) {
    keys.push(options.queryKey);

    loadedFunctions?.add(options.queryKey[1]);

    return queryClient.query(options);
  }

  try {
    await Promise.race([
      run({ query, stop }),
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

      return Result.fail(
        new DashboardLoadTimeoutError({
          operation: "loadDashboardRoute",
          reason: "DeadlineExceeded",
          pathname: location.pathname,
          timeoutMs: LOAD_TIMEOUT_MS,
          message: "Dashboard page load timed out. Try loading the page again.",
        }),
      );
    }

    return Result.void;
  } finally {
    clearTimeout(timer);

    if (onAbort) stop.removeEventListener("abort", onAbort);
  }
}

/**
 * Route-loader boundary around `attemptDashboardLoad`: TanStack Router reports a loader failure
 * only when the handler rejects, so a timeout is thrown as its `DashboardLoadTimeoutError`.
 *
 * @throws {DashboardLoadTimeoutError} When the load deadline expires before the route's data arrives.
 */
export async function loadDashboardRoute(args: DashboardLoadArgs, run: DashboardLoad) {
  const outcome = await attemptDashboardLoad(args, run);

  if (Result.isFailure(outcome)) throw outcome.failure;
}
