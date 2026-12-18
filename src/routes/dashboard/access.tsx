import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { ContentPage } from "@/components/content-page";
import { PageLoading } from "@/components/page-loading";
import { RouteErrorScreen } from "@/components/route-error";
import { Text } from "@/components/text";
import { AccessTable } from "@/features/access/access-table";
import { currentUserQuery } from "@/lib/convex-queries";
import { loadDashboardRoute } from "@/lib/dashboard-load";

/** Dashboard route listing signed-in people and whether each is an Admin, a Helper, or has no access. */
export const Route = createFileRoute("/dashboard/access")({
  codeSplitGroupings: [["component"]],
  loader: {
    staleReloadMode: "blocking",
    handler: (args) =>
      loadDashboardRoute(args, async ({ query }) => {
        await Promise.all([
          query(currentUserQuery()),
          query(convexQuery(api.memberships.listPeople, {})),
        ]);
      }),
  },
  errorComponent: RouteErrorScreen,
  component: Access,
});

function Access() {
  const { data: people } = useQuery(convexQuery(api.memberships.listPeople, {}));
  const { data: currentUser } = useQuery(currentUserQuery());

  if (people === undefined || !currentUser) return <PageLoading label="Loading access" />;

  return (
    <ContentPage
      title="Access"
      description={<Text variant="muted">People who have signed in.</Text>}
    >
      <AccessTable list={people} currentUserId={currentUser._id} />
    </ContentPage>
  );
}
