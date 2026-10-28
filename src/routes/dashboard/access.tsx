import { createFileRoute } from "@tanstack/react-router";
import { usePaginatedQuery, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { AccessTable } from "@/components/dashboard/access-table";
import { AccessTableSkeleton } from "@/components/dashboard/skeletons";

const PAGE_SIZE = 50;

export const Route = createFileRoute("/dashboard/access")({
  component: Access,
});

function Access() {
  const people = usePaginatedQuery(api.memberships.listPeople, {}, { initialNumItems: PAGE_SIZE });
  const currentUser = useQuery(api.users.current);

  if (people.status === "LoadingFirstPage" || !currentUser) return <AccessTableSkeleton />;

  return (
    <Stack gap={6}>
      <Stack gap={1}>
        <Text variant="title">Access</Text>
        <Text variant="muted">
          People who have signed in. Anyone with access is an admin; the last admin cannot be
          revoked.
        </Text>
      </Stack>
      <AccessTable
        people={people.results}
        currentUserId={currentUser._id}
        status={people.status}
        onLoadMore={() => people.loadMore(PAGE_SIZE)}
      />
    </Stack>
  );
}
