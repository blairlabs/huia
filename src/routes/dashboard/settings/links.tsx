import { createFileRoute, notFound } from "@tanstack/react-router";
import { PageLoading } from "@/components/page-loading";
import { RouteErrorScreen } from "@/components/route-error";
import { OrgLinkSettings } from "@/features/organisation/org-settings-pages";
import { organisationQuery } from "@/lib/convex-queries";
import { loadDashboardRoute } from "@/lib/dashboard-load";
import { useOrg } from "@/lib/use-org";

export const Route = createFileRoute("/dashboard/settings/links")({
  codeSplitGroupings: [["component"]],
  loader: {
    staleReloadMode: "blocking",
    handler: (args) =>
      loadDashboardRoute(args, async ({ query }) => {
        await query(organisationQuery());
      }),
  },
  errorComponent: RouteErrorScreen,
  component: OrgLinks,
});

function OrgLinks() {
  const { org, isAdmin } = useOrg();

  if (org === undefined) return <PageLoading label="Loading link settings" />;

  if (org === null) throw notFound();

  return <OrgLinkSettings key={org._id} org={org} isAdmin={isAdmin} />;
}
