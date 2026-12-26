import { useEffect, useRef, useState } from "react";
import { convexQuery } from "@convex-dev/react-query";
import type { QueryClient, QueryKey } from "@tanstack/react-query";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { currentUserQuery, organizationQuery } from "@/lib/convex-queries";
import type { OrgDoc } from "@/lib/convex-queries";
import { accessHasPermission } from "@/shared/permissions";
import { todayInTimeZone } from "@/shared/time-zone";

/** Results of the overview page's queries, streamed with the page. A missing one is left for the browser to load. */
export type PageOverviewData = {
  user?: FunctionReturnType<typeof api.users.current>;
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
 */
export function seedPageOverviewData(queryClient: QueryClient, data: PageOverviewData): void {
  function seed(queryKey: QueryKey, value: PageQueryResult) {
    const status = queryClient.getQueryState(queryKey)?.status ?? "pending";

    if (value !== undefined && status === "pending") queryClient.setQueryData(queryKey, value);
  }

  const { user, access, org, workingSet, dailyRegistrations } = data;

  seed(currentUserQuery().queryKey, user);
  seed(convexQuery(api.memberships.current).queryKey, access);
  seed(organizationQuery().queryKey, org);

  if (!accessHasPermission(access, "analytics:read")) return;

  seed(convexQuery(api.events.queries.workingSetForOrg, {}).queryKey, workingSet);

  if (org && dailyRegistrations?.today === todayInTimeZone(org.timeZone)) {
    const { today, days } = dailyRegistrations;

    seed(convexQuery(api.analytics.dailyRegistrationsForOrg, { today }).queryKey, days);
  }
}

/** Takes the streamed data out of the router context, so that only the first mount of the dashboard can have it. */
function takeStreamedData(
  streamed: StreamedPageOverviewData,
): Promise<PageOverviewData | undefined> | undefined {
  const { pending } = streamed;
  delete streamed.pending;

  return pending;
}

/**
 * Puts the overview data streamed with the page into the query cache once it arrives. Only the mount
 * that hydrates the page takes the data, so a later visit, perhaps by another person, never uses it.
 *
 * @returns Whether the person and their Access have arrived, so the dashboard can show its data
 * before its Convex client has authenticated.
 */
export function usePageOverviewData(
  streamed: StreamedPageOverviewData,
  queryClient: QueryClient,
): boolean {
  const [hasArrived, setHasArrived] = useState(false);
  const taken = useRef<Promise<PageOverviewData | undefined>>(undefined);

  useEffect(() => {
    let isMounted = true;
    taken.current ??= takeStreamedData(streamed);

    async function showStreamedData() {
      const data = await taken.current;

      if (!isMounted || !data) return;

      seedPageOverviewData(queryClient, data);
      setHasArrived(Boolean(data.user && data.access));
    }

    void showStreamedData();

    return () => {
      isMounted = false;
    };
  }, [streamed, queryClient]);

  return hasArrived;
}
