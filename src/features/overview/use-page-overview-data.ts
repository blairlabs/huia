import { useEffect, useState } from "react";
import { convexQuery } from "@convex-dev/react-query";
import type { QueryClient, QueryKey } from "@tanstack/react-query";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { currentUserQuery, organizationQuery } from "@/lib/convex-queries";
import type { OrgDoc } from "@/lib/convex-queries";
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
 * value. Daily registrations for another day than the browser's own today are left out.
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
  seed(convexQuery(api.events.queries.workingSetForOrg, {}).queryKey, workingSet);

  if (org && dailyRegistrations?.today === todayInTimeZone(org.timeZone)) {
    const { today, days } = dailyRegistrations;

    seed(convexQuery(api.analytics.dailyRegistrationsForOrg, { today }).queryKey, days);
  }
}

function dropStreamedData(streamed: StreamedPageOverviewData): void {
  delete streamed.pending;
}

/**
 * Puts the overview data streamed with the page into the query cache once it arrives, and drops it
 * even if the dashboard has unmounted by then, so that a later visit never uses it.
 *
 * @returns Whether the page's data has arrived, so the dashboard can show it before its Convex client
 * has authenticated.
 */
export function usePageOverviewData(
  streamed: StreamedPageOverviewData,
  queryClient: QueryClient,
): boolean {
  const [hasArrived, setHasArrived] = useState(false);

  useEffect(() => {
    let isMounted = true;

    async function takeStreamedData() {
      const data = await streamed.pending;

      dropStreamedData(streamed);

      if (!isMounted || !data) return;

      seedPageOverviewData(queryClient, data);
      setHasArrived(true);
    }

    void takeStreamedData();

    return () => {
      isMounted = false;
    };
  }, [streamed, queryClient]);

  return hasArrived;
}
