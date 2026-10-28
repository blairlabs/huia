import { useMemo, useState } from "react";
import { useMutation, type PaginationStatus } from "convex/react";
import { toast } from "sonner";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Row, Stack } from "@/components/layout";
import { EntityAvatar } from "@/components/entity-avatar";
import { DeleteConfirmationDialog } from "@/components/dashboard/delete-confirmation-dialog";
import { toastError } from "@/lib/toast";

type Person = FunctionReturnType<typeof api.memberships.listPeople>["page"][number];

function personName(person: Person): string {
  return person.user.name || person.user.email;
}

function isAdmin(person: Person): boolean {
  return person.membership?.status === "active";
}

function PersonCell({ person }: { person: Person }) {
  return (
    <Row gap={2}>
      <EntityAvatar
        className="size-7"
        seed={person.user.email}
        name={personName(person)}
        src={person.user.profilePictureUrl}
      />
      <Stack gap={0}>
        <span className="text-sm font-medium">{personName(person)}</span>
        <span className="text-xs text-muted-foreground">{person.user.email}</span>
      </Stack>
    </Row>
  );
}

function GrantButton({ userId }: { userId: Id<"users"> }) {
  const grant = useMutation(api.memberships.grant);
  const [pending, setPending] = useState(false);

  return (
    <Button
      size="sm"
      disabled={pending}
      onClick={async () => {
        setPending(true);
        try {
          await grant({ userId });
          toast.success("Access granted");
        } catch (err) {
          toastError(err, "Could not grant access");
        } finally {
          setPending(false);
        }
      }}
    >
      {pending ? "Granting…" : "Grant access"}
    </Button>
  );
}

function RevokeButton({ membershipId, name }: { membershipId: Id<"memberships">; name: string }) {
  const revoke = useMutation(api.memberships.revoke);
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        Revoke
      </Button>
      <DeleteConfirmationDialog
        title="Revoke access?"
        description={
          <>
            {name} will no longer be able to manage the club. Their earlier check-ins stay
            attributed to them, and an admin can grant access again later.
          </>
        }
        confirmLabel="Revoke access"
        pendingLabel="Revoking…"
        errorLabel="Could not revoke access"
        open={open}
        onOpenChange={setOpen}
        onConfirm={async () => {
          await revoke({ membershipId });
        }}
      />
    </>
  );
}

export function AccessTable({
  people,
  currentUserId,
  status,
  onLoadMore,
}: {
  people: Person[];
  currentUserId: string;
  status: PaginationStatus;
  onLoadMore: () => void;
}) {
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return people;
    return people.filter(
      (person) =>
        personName(person).toLowerCase().includes(query) ||
        person.user.email.toLowerCase().includes(query),
    );
  }, [people, search]);

  return (
    <Stack gap={4}>
      <Input
        placeholder="Search by name or email…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="max-w-xs"
      />

      {filtered.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>
              {people.length === 0 ? "No one has signed in yet" : "No matches"}
            </EmptyTitle>
            <EmptyDescription>
              {people.length === 0
                ? "People appear here once they sign in with their club account."
                : "Try a different name or email."}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Person</TableHead>
              <TableHead>Access</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.map((person) => {
              const admin = isAdmin(person);
              const name = personName(person);
              return (
                <TableRow key={person.user._id}>
                  <TableCell>
                    <PersonCell person={person} />
                  </TableCell>
                  <TableCell>
                    <Row gap={2}>
                      <Badge variant={admin ? "secondary" : "outline"}>
                        {admin ? "Admin" : "No access"}
                      </Badge>
                      {person.user._id === currentUserId ? (
                        <span className="text-xs text-muted-foreground">You</span>
                      ) : null}
                    </Row>
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end">
                      {admin && person.membership ? (
                        <RevokeButton membershipId={person.membership._id} name={name} />
                      ) : (
                        <GrantButton userId={person.user._id} />
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      {status === "CanLoadMore" || status === "LoadingMore" ? (
        <Button
          variant="outline"
          size="sm"
          className="w-fit"
          disabled={status === "LoadingMore"}
          onClick={onLoadMore}
        >
          {status === "LoadingMore" ? "Loading…" : "Load more"}
        </Button>
      ) : null}
    </Stack>
  );
}
