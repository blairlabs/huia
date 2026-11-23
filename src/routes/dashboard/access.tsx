import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { AccessTable } from "@/features/access/access-table";
import { AccessTableSkeleton } from "@/features/access/access-table-skeleton";
import { currentUserQuery } from "@/lib/convex-queries";

export const Route = createFileRoute("/dashboard/access")({
  component: Access,
});

function Access() {
  const { data: people } = useQuery(convexQuery(api.memberships.listPeople));
  const { data: currentUser } = useQuery(currentUserQuery());

  if (people === undefined || !currentUser) return <AccessTableSkeleton />;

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
