import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { convexQuery } from "@convex-dev/react-query";
import type { Query, QueryClient, QueryKey } from "@tanstack/react-query";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { currentUserQuery, organizationQuery } from "@/lib/convex-queries";
import type { OrgDoc } from "@/lib/convex-queries";
import { pageConvexTokenReplaced } from "@/lib/auth-client";
import { accessHasPermission } from "@/shared/permissions";
import { todayInTimeZone } from "@/shared/time-zone";

/** The person's User record without `subject` and `avatarStorageId`, which only Convex functions read. */
export type PageUser = Omit<
  NonNullable<FunctionReturnType<typeof api.users.current>>,
  "subject" | "avatarStorageId"
>;

/** Results of the overview page's queries, streamed with the page. A missing one is left for the browser to load. */
export type PageOverviewData = {
  user?: PageUser | null;
  access?: FunctionReturnType<typeof api.memberships.current>;
  org?: OrgDoc;
  workingSet?: FunctionReturnType<typeof api.events.queries.workingSetForOrg>;
  dailyRegistrations?: {
    today: number;
    days: FunctionReturnType<typeof api.analytics.dailyRegistrationsForOrg>;
  };
};

/** Overview data streamed with the page: a promise from the render until the browser has used it once. */
export type StreamedPageOverviewData = { pending?: Promise<PageOverviewData | undefined> };

type DailyRegistrations = NonNullable<PageOverviewData["dailyRegistrations"]>;

type PageQueryResult =
  | PageOverviewData[Exclude<keyof PageOverviewData, "dailyRegistrations">]
  | DailyRegistrations["days"];

/**
 * Fills the query cache with a page's streamed results, for Convex's live results to replace. A query
 * that already has a live result or error keeps it, so a late stream never brings back an older
 * value. The events and registrations are left out for a person
 * whose role sends them to another page, and registrations for another day than the browser's today.
 *
 * @returns A function that removes the streamed results no live result has replaced yet.
 */
function seedPageOverviewData(queryClient: QueryClient, data: PageOverviewData): () => void {
  const queryCache = queryClient.getQueryCache();
  const seeded: { query: Query; dataUpdateCount: number }[] = [];

  function seed(queryKey: QueryKey, value: PageQueryResult) {
    const status = queryClient.getQueryState(queryKey)?.status ?? "pending";

    if (value === undefined || status !== "pending") return;

    queryClient.setQueryData(queryKey, value);
    const query = queryCache.find({ queryKey });

    if (query) seeded.push({ query, dataUpdateCount: query.state.dataUpdateCount });
  }

  function removeSeeded() {
    for (const { query, dataUpdateCount } of seeded) {
      if (query.state.dataUpdateCount === dataUpdateCount) queryCache.remove(query);
    }
  }

  const { user, access, org, workingSet, dailyRegistrations } = data;

  seed(currentUserQuery().queryKey, user);
  seed(convexQuery(api.memberships.current).queryKey, access);
  seed(organizationQuery().queryKey, org);

  if (!accessHasPermission(access, "analytics:read")) return removeSeeded;

  seed(convexQuery(api.events.queries.workingSetForOrg, {}).queryKey, workingSet);

  if (org && dailyRegistrations?.today === todayInTimeZone(org.timeZone)) {
    const { today, days } = dailyRegistrations;

    seed(convexQuery(api.analytics.dailyRegistrationsForOrg, { today }).queryKey, days);
  }

  return removeSeeded;
}

/** Takes the streamed data out of the router context, so that only the first mount of the dashboard can have it. */
function takeStreamedData(
  streamed: StreamedPageOverviewData,
): Promise<PageOverviewData | undefined> | undefined {
  const { pending } = streamed;
  delete streamed.pending;

  return pending;
}

function onPageTokenReplaced(listener: () => void) {
  pageConvexTokenReplaced.addEventListener("abort", listener);

  return () => pageConvexTokenReplaced.removeEventListener("abort", listener);
}

/**
 * Puts the overview data streamed with the page into the query cache once it arrives. Only the mount
 * that hydrates the page takes the data, so a later visit, perhaps by another person, never uses it.
 *
 * The data is used only while Convex uses the token that loaded it, so both always belong to the
 * same person. Once the browser asks for another token, or the mount ends, data still on its way is
 * dropped, and streamed results that no live result has replaced leave the cache.
 *
 * @returns Whether the person and their Access have arrived and are still theirs, so the dashboard
 * can show its data before its Convex client has authenticated.
 */
export function usePageOverviewData(
  streamed: StreamedPageOverviewData,
  queryClient: QueryClient,
): boolean {
  const usesPageToken = useSyncExternalStore(
    onPageTokenReplaced,
    () => !pageConvexTokenReplaced.aborted,
    () => true,
  );

  const [hasArrived, setHasArrived] = useState(false);
  const taken = useRef<Promise<PageOverviewData | undefined>>(undefined);

  useEffect(() => {
    taken.current ??= takeStreamedData(streamed);

    if (!usesPageToken) return;

    let isCurrent = true;
    let removeSeeded: (() => void) | undefined;

    async function showStreamedData() {
      const data = await taken.current;

      if (!isCurrent || !data) return;

      removeSeeded = seedPageOverviewData(queryClient, data);
      setHasArrived(Boolean(data.user && data.access));
    }

    void showStreamedData();

    return () => {
      isCurrent = false;
      removeSeeded?.();
    };
  }, [streamed, queryClient, usesPageToken]);

  return usesPageToken && hasArrived;
}
