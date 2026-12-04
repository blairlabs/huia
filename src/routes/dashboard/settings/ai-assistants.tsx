import { convexQuery } from "@convex-dev/react-query";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { api } from "@/convex/_generated/api";
import { PageLoading } from "@/components/page-loading";
import { RouteErrorScreen } from "@/components/route-error";
import { AiAssistantsSettings } from "@/features/ai-assistants/ai-assistants-settings";
import { organizationQuery } from "@/lib/convex-queries";
import { loadDashboardRoute } from "@/lib/dashboard-load";
import { useOrg } from "@/lib/use-org";

export const Route = createFileRoute("/dashboard/settings/ai-assistants")({
  codeSplitGroupings: [["component"]],
  loader: {
    staleReloadMode: "blocking",
    handler: (args) =>
      loadDashboardRoute(args, async ({ query }) => {
        await Promise.all([
          query(organizationQuery()),
          query(convexQuery(api.oauthGrants.listMine, {})),
        ]);
      }),
  },
  errorComponent: RouteErrorScreen,
  component: AiAssistantsPage,
});

function AiAssistantsPage() {
  const { org, isAdmin } = useOrg();

  if (org === undefined) return <PageLoading label="Loading AI assistants" />;

  if (org === null) throw notFound();

  return <AiAssistantsSettings org={org} isAdmin={isAdmin} />;
}
