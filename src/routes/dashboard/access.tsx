import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { AccessTable } from "@/components/dashboard/access-table";
import { AccessTableSkeleton } from "@/components/dashboard/skeletons";

export const Route = createFileRoute("/dashboard/access")({
  component: Access,
});

function Access() {
  const people = useQuery(api.memberships.listPeople);
  const currentUser = useQuery(api.users.current);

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
