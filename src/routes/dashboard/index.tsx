import { convexQuery } from "@convex-dev/react-query";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { createIsomorphicFn } from "@tanstack/react-start";
import { api } from "@/convex/_generated/api";
import { PageLoading } from "@/components/page-loading";
import { RouteErrorScreen } from "@/components/route-error";
import { OverviewPage } from "@/features/overview/overview-page";
import { organizationQuery } from "@/lib/convex-queries";
import type { OrgDoc } from "@/lib/convex-queries";
import type { RouterContext } from "@/lib/router-context";
import { loadDashboardRoute } from "@/lib/dashboard-load";
import { useOrg } from "@/lib/use-org";
import { todayInTimeZone } from "@/shared/time-zone";

/**
 * Starts loading the overview's data with the Convex token of the page being rendered, for the page
 * to stream once it arrives. In the browser it does nothing: the page's own queries load the data.
 */
const startPageOverviewData = createIsomorphicFn()
  .server(async ({ pageConvexToken, pageOverviewData }: RouterContext) => {
    if (!pageConvexToken.pending) return;

    const { loadPageOverviewData } = await import("@/features/overview/load-page-overview-data");

    pageOverviewData.pending = loadPageOverviewData(pageConvexToken.pending);
  })
  .client(() => {});

/** Dashboard overview route preloading the Organisation, its visible overview Events, and daily Registration metrics. */
export const Route = createFileRoute("/dashboard/")({
  codeSplitGroupings: [["component"]],
  beforeLoad: ({ context }) => startPageOverviewData(context),
  loader: {
    staleReloadMode: "blocking",
    handler: (args) =>
      loadDashboardRoute(args, async ({ query, stop }) => {
        const cachedOrg = args.context.queryClient.getQueryData<OrgDoc | null>(
          organizationQuery().queryKey,
        );

        const cachedToday = cachedOrg ? todayInTimeZone(cachedOrg.timeZone) : undefined;

        const [org] = await Promise.all([
          query(organizationQuery()),
          query(convexQuery(api.events.queries.workingSetForOrg, {})),
          cachedToday === undefined
            ? undefined
            : query(convexQuery(api.analytics.dailyRegistrationsForOrg, { today: cachedToday })),
        ]);

        if (org && cachedToday === undefined && !stop.aborted) {
          await query(
            convexQuery(api.analytics.dailyRegistrationsForOrg, {
              today: todayInTimeZone(org.timeZone),
            }),
          );
        }
      }),
  },
  errorComponent: RouteErrorScreen,
  component: OrgOverview,
});

function OrgOverview() {
  const { org } = useOrg();

  if (org === undefined) return <PageLoading label="Loading overview" />;

  if (org === null) throw notFound();

  return <OverviewPage org={org} />;
}
