import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { Stack } from "@/components/layout";
import { PageLoading } from "@/components/page-loading";
import { RouteErrorScreen } from "@/components/route-error";
import { Text } from "@/components/text";
import { AccessTable } from "@/features/access/access-table";
import { currentUserQuery } from "@/lib/convex-queries";
import { loadDashboardRoute } from "@/lib/dashboard-load";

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
    <Stack gap={6}>
      <Stack gap={1}>
        <Text variant="title">Access</Text>
        <Text variant="muted">
          People who have signed in. Admins manage events, settings, and access; helpers can check
          participants in and reprint badges at the door. The last admin cannot be demoted or
          revoked.
        </Text>
      </Stack>
      <AccessTable list={people} currentUserId={currentUser._id} />
    </Stack>
  );
}
