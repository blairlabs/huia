import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { AccessTable } from "@/components/dashboard/access-table";
import { AccessTableSkeleton } from "@/components/dashboard/skeletons/access-table-skeleton";

export const Route = createFileRoute("/dashboard/access")({
  component: Access,
});

function Access() {
  const { data: people } = useQuery(convexQuery(api.memberships.listPeople));
  const { data: currentUser } = useQuery(convexQuery(api.users.current));

  if (people === undefined || !currentUser) return <AccessTableSkeleton />;

  return (
    <Stack gap={6}>
      <Stack gap={1}>
        <Text variant="title">Access</Text>
        <Text variant="muted">
          People who have signed in. Anyone with access is an admin; the last admin cannot be
          revoked.
        </Text>
      </Stack>
      <AccessTable list={people} currentUserId={currentUser._id} />
    </Stack>
  );
}
