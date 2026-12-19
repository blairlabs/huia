import { convexQuery } from "@convex-dev/react-query";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { api } from "@/convex/_generated/api";
import { PageLoading } from "@/components/page-loading";
import { RouteErrorScreen } from "@/components/route-error";
import { OverviewPage } from "@/features/overview/overview-page";
import { organizationQuery } from "@/lib/convex-queries";
import type { OrgDoc } from "@/lib/convex-queries";
import { loadDashboardRoute } from "@/lib/dashboard-load";
import { useOrg } from "@/lib/use-org";
import { todayInTimeZone } from "@/shared/time-zone";

/** Dashboard overview route preloading the Organisation, its visible overview Events, and daily Registration metrics. */
export const Route = createFileRoute("/dashboard/")({
  codeSplitGroupings: [["component"]],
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
