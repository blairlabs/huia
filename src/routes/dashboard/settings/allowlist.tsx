import { convexQuery } from "@convex-dev/react-query";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { api } from "@/convex/_generated/api";
import { PageLoading } from "@/components/page-loading";
import { RouteErrorScreen } from "@/components/route-error";
import { AllowlistSettings } from "@/features/organization/allowlist-settings";
import { organizationQuery } from "@/lib/convex-queries";
import { loadDashboardRoute } from "@/lib/dashboard-load";
import { useOrg } from "@/lib/use-org";

/** Settings route for configuring the Organisation's external Allowlist endpoint and bearer secret. */
export const Route = createFileRoute("/dashboard/settings/allowlist")({
  codeSplitGroupings: [["component"]],
  loader: {
    staleReloadMode: "blocking",
    handler: (args) =>
      loadDashboardRoute(args, async ({ query }) => {
        await Promise.all([
          query(organizationQuery()),
          query(convexQuery(api.allowlist.getSettings, {})),
        ]);
      }),
  },
  errorComponent: RouteErrorScreen,
  component: OrgAllowlist,
});

function OrgAllowlist() {
  const { org } = useOrg();
  const { data: settings } = useQuery(convexQuery(api.allowlist.getSettings, {}));

  if (org === undefined || settings === undefined) {
    return <PageLoading label="Loading allowlist settings" />;
  }

  if (org === null) throw notFound();

  return <AllowlistSettings settings={settings} timeZone={org.timeZone} />;
}
