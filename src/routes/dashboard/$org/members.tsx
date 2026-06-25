import { createFileRoute, notFound } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { EntityAvatar } from "@/components/entity-avatar";
import { InviteMemberDialog } from "@/components/dashboard/invite-member-dialog";
import { RemoveMemberDialog } from "@/components/dashboard/remove-member-dialog";
import { MembersTableSkeleton } from "@/components/dashboard/skeletons";
import { useOrg } from "@/lib/use-org";

export const Route = createFileRoute("/dashboard/$org/members")({
  component: Members,
});

function Members() {
  const { org, isOwner } = useOrg();
  const currentUser = useQuery(api.users.current);
  const members = useQuery(api.memberships.listForOrg, org ? { orgId: org._id } : "skip");
  const changeRole = useMutation(api.memberships.changeRole);
  const isLoading = org === undefined || members === undefined || currentUser === undefined;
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

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Member</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="w-40">Role</TableHead>
            {isOwner ? <TableHead className="w-28" /> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {members.map((m) => {
            const name =
              [m.user?.firstName, m.user?.lastName].filter(Boolean).join(" ") ||
              m.user?.email ||
              "Unknown";
            const isActive = m.status === "active";
            const isSelf = currentUser?._id === m.userId;

            return (
              <TableRow key={m._id}>
                <TableCell>
                  <Row gap={2}>
                    <EntityAvatar
                      className="size-7"
                      seed={m.user?.email ?? m._id}
                      name={name}
                      src={m.user?.profilePictureUrl}
                    />
                    <Stack gap={0}>
                      <span className="text-sm font-medium">{name}</span>
                      <span className="text-xs text-muted-foreground">{m.user?.email}</span>
                    </Stack>
                  </Row>
                </TableCell>
                <TableCell>
                  <Badge variant={isActive ? "secondary" : "outline"}>{m.status}</Badge>
                </TableCell>
                <TableCell>
                  {isOwner && !isSelf ? (
                    <NativeSelect
                      value={m.role}
                      onChange={async (e) => {
                        try {
                          await changeRole({
                            membershipId: m._id as Id<"memberships">,
                            role: e.target.value as "owner" | "member",
                          });
                        } catch (err) {
                          toast.error(err instanceof Error ? err.message : "Failed");
                        }
                      }}
                    >
                      <NativeSelectOption value="owner">Owner</NativeSelectOption>
                      <NativeSelectOption value="member">Member</NativeSelectOption>
                    </NativeSelect>
                  ) : (
                    <span className="text-sm capitalize">{m.role}</span>
                  )}
                </TableCell>
                {isOwner ? (
                  <TableCell>
                    {!isSelf ? (
                      <RemoveMemberDialog membershipId={m._id} memberName={name}>
                        <Button variant="ghost" size="sm">
                          Remove
                        </Button>
                      </RemoveMemberDialog>
                    ) : null}
                  </TableCell>
                ) : null}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </Stack>
  );
}
