import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Avatar, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { CenteredMessage, Muted, PageTitle, Row, Stack } from "@/components/primitives";
import { GeneratedAvatar } from "@/components/generated-avatar";
import { InviteMemberDialog } from "@/components/dashboard/invite-member-dialog";
import { useOrg } from "@/lib/use-org";

export const Route = createFileRoute("/dashboard/$org/members")({
  component: Members,
});

function Members() {
  const { org, isOwner } = useOrg();
  const members = useQuery(api.memberships.listForOrg, org ? { orgId: org._id } : "skip");
  const changeRole = useMutation(api.memberships.changeRole);

  if (org === undefined || members === undefined)
    return <CenteredMessage>Loading…</CenteredMessage>;
  if (org === null) return <CenteredMessage>Organisation not found.</CenteredMessage>;

  return (
    <Stack gap={6}>
      <Row className="justify-between">
        <Stack gap={1}>
          <PageTitle>Members</PageTitle>
          <Muted>
            {isOwner
              ? "Invite collaborators and manage their roles."
              : "People in this organisation."}
          </Muted>
        </Stack>
        {isOwner ? <InviteMemberDialog orgId={org._id} /> : null}
      </Row>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Member</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="w-40">Role</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {members.map((m) => {
            const name =
              [m.user?.firstName, m.user?.lastName].filter(Boolean).join(" ") ||
              m.user?.email ||
              "Unknown";
            return (
              <TableRow key={m._id}>
                <TableCell>
                  <Row gap={2}>
                    <Avatar className="size-7 rounded-md">
                      {m.user?.profilePictureUrl ? (
                        <AvatarImage src={m.user.profilePictureUrl} alt={name} />
                      ) : null}
                      <GeneratedAvatar seed={m.user?.email ?? m._id} name={name} />
                    </Avatar>
                    <Stack gap={0}>
                      <span className="text-sm font-medium">{name}</span>
                      <span className="text-xs text-muted-foreground">{m.user?.email}</span>
                    </Stack>
                  </Row>
                </TableCell>
                <TableCell>
                  <Badge variant={m.status === "active" ? "secondary" : "outline"}>
                    {m.status}
                  </Badge>
                </TableCell>
                <TableCell>
                  {isOwner ? (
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
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </Stack>
  );
}
