import { createFileRoute, notFound } from "@tanstack/react-router";
import { PageLoading } from "@/components/page-loading";
import { RouteErrorScreen } from "@/components/route-error";
import { OrgGeneralSettings } from "@/features/organization/org-general-settings";
import { organizationQuery } from "@/lib/convex-queries";
import { loadDashboardRoute } from "@/lib/dashboard-load";
import { useOrg } from "@/lib/use-org";

/** Settings route for the Organisation's name, public description, Time zone, and Country. */
export const Route = createFileRoute("/dashboard/settings/")({
  codeSplitGroupings: [["component"]],
  loader: {
    staleReloadMode: "blocking",
    handler: (args) =>
      loadDashboardRoute(args, async ({ query }) => {
        await query(organizationQuery());
      }),
  },
  errorComponent: RouteErrorScreen,
  component: OrgGeneral,
});

function OrgGeneral() {
  const { org, isAdmin } = useOrg();

  if (org === undefined) return <PageLoading label="Loading organisation settings" />;

  if (org === null) throw notFound();

  return <OrgGeneralSettings key={org._id} org={org} isAdmin={isAdmin} />;
}
