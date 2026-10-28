import { createFileRoute, notFound } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { InviteMemberDialog } from "@/components/dashboard/invite-member-dialog";
import { MembersDataTable } from "@/components/dashboard/members-data-table";
import { MembersTableSkeleton } from "@/components/dashboard/skeletons";
import { useOrg } from "@/lib/use-org";

export const Route = createFileRoute("/dashboard/$org/members")({
  component: Members,
});

function Members() {
  const { org, isOwner } = useOrg();
  const currentUser = useQuery(api.users.current);
  const members = useQuery(api.memberships.listForOrg, org ? { orgId: org._id } : "skip");
  const isLoading =
    org === undefined || members === undefined || currentUser === undefined || currentUser === null;
  const isNotFound = org === null;

  if (isLoading) return <MembersTableSkeleton showAction={org === undefined || isOwner} />;
  if (isNotFound) throw notFound();

  return (
    <Stack gap={6}>
      <Row className="justify-between">
        <Stack gap={1}>
          <Text variant="title">Members</Text>
          <Text variant="muted">
            {isOwner
              ? "Invite collaborators and manage their roles."
              : "People in this organisation."}
          </Text>
        </Stack>
        {isOwner ? <InviteMemberDialog orgId={org._id} /> : null}
      </Row>

      <MembersDataTable members={members.rows} currentUserId={currentUser._id} isOwner={isOwner} />
    </Stack>
  );
}
