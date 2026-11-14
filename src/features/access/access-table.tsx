import { Text } from "@/components/text";
import { PendingLabel } from "@/components/pending-label";
import { SearchIcon, UsersIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { useMutation } from "convex/react";
import { toast, toastError } from "@/lib/toast";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import { ActionConfirmationDialog } from "@/components/action-confirmation-dialog";
import { describeFilteredListCount, describeListCount } from "@/lib/describe-list-count";
import { EmptyState } from "@/components/empty-state";

type PeopleList = FunctionReturnType<typeof api.memberships.listPeople>;

type Person = PeopleList["rows"][number];

const PEOPLE_NOUN = { singular: "person", plural: "people" };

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
        size={28}
        seed={person.user.email}
        name={personName(person)}
        src={person.user.profilePictureUrl}
      />
      <Stack gap={0}>
        <span className="text-sm font-medium">{personName(person)}</span>
        <Text variant="caption" as="span">
          {person.user.email}
        </Text>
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
      <PendingLabel pending={pending} label="Grant access" pendingLabel="Granting…" />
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
      <ActionConfirmationDialog
        title="Revoke access?"
        description={
          <>
            {name} will no longer be able to manage the organisation. Their earlier check-ins stay
            attributed to them, and an admin can grant access again later.
          </>
        }
        confirmLabel="Revoke access"
        confirmVariant="destructive"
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

export function AccessTable({ list, currentUserId }: { list: PeopleList; currentUserId: string }) {
  const [search, setSearch] = useState("");
  const people = list.rows;

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();

    if (!query) return people;

    return people.filter(
      (person) =>
        personName(person).toLowerCase().includes(query) ||
        person.user.email.toLowerCase().includes(query),
    );
  }, [people, search]);

  const isFiltering = search.trim().length > 0;

  return (
    <Stack gap={4}>
      <Row className="justify-between">
        <Input
          size="sm"
          placeholder="Search by name or email…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="max-w-xs"
        />
        <Stack gap={0} className="items-end">
          <Text as="span">{describeListCount(list, PEOPLE_NOUN)}</Text>
          {isFiltering ? (
            <Text variant="caption" as="span">
              {describeFilteredListCount(list, filtered.length, PEOPLE_NOUN)}
            </Text>
          ) : null}
        </Stack>
      </Row>

      {filtered.length === 0 ? (
        <EmptyState
          bordered
          icon={people.length === 0 ? UsersIcon : SearchIcon}
          title={people.length === 0 ? "No one has signed in yet" : "No matches"}
          description={
            people.length === 0
              ? "People appear here once they sign in with their organisation account."
              : "Try a different name or email."
          }
        />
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
                        <Text variant="caption" as="span">
                          You
                        </Text>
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
    </Stack>
  );
}
