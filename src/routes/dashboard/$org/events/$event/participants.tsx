import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import { Delete02Icon, Cancel01Icon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Card, CardContent } from "@/components/ui/card";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { ParticipantsTableSkeleton } from "@/components/dashboard/skeletons";
import { DeleteRegistrationDialog } from "@/components/dashboard/delete-registration-dialog";
import { UndoCheckInDialog } from "@/components/dashboard/undo-check-in-dialog";
import { useEvent } from "@/lib/use-event";

export const Route = createFileRoute("/dashboard/$org/events/$event/participants")({
  component: Participants,
});

function Participants() {
  const { eventId } = useEvent();
  const registrations = useQuery(api.registrations.listForEvent, { eventId });
  const cancel = useMutation(api.registrations.cancel);

  const isLoading = registrations === undefined;

  if (isLoading) return <ParticipantsTableSkeleton />;

  async function run(fn: () => Promise<unknown>) {
    try {
      await fn();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed");
    }
  }

  return (
    <Stack gap={6}>
      <Stack gap={1}>
        <Text variant="title">Participants</Text>
        <Text variant="muted">
          <span className="tabular-nums">{registrations.length}</span> registration(s)
        </Text>
      </Stack>

      {registrations.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <Text variant="muted">No registrations yet.</Text>
          </CardContent>
        </Card>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Check-in</TableHead>
              <TableHead className="w-24" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {registrations.map((reg) => {
              const isRegistered = reg.status === "registered";
              const isCheckedIn = Boolean(reg.ticket?.checkedInAt);

              return (
                <TableRow key={reg._id}>
                  <TableCell className="font-medium">{reg.attendeeName}</TableCell>
                  <TableCell className="text-muted-foreground">{reg.attendeeEmail}</TableCell>
                  <TableCell>
                    <Badge variant={isRegistered ? "secondary" : "outline"}>{reg.status}</Badge>
                  </TableCell>
                  <TableCell>
                    {isCheckedIn ? <Badge>Checked in</Badge> : <Text variant="muted">—</Text>}
                  </TableCell>
                  <TableCell>
                    <Row gap={1} className="justify-end">
                      {isCheckedIn && reg.ticket ? (
                        <UndoCheckInDialog
                          ticketId={reg.ticket._id}
                          attendeeName={reg.attendeeName}
                        >
                          <Button variant="ghost" size="sm">
                            Undo check-in
                          </Button>
                        </UndoCheckInDialog>
                      ) : null}
                      {isRegistered ? (
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          title="Cancel registration"
                          onClick={() => run(() => cancel({ registrationId: reg._id }))}
                        >
                          <HugeiconsIcon icon={Cancel01Icon} size={16} />
                        </Button>
                      ) : null}
                      <DeleteRegistrationDialog
                        registrationId={reg._id}
                        attendeeName={reg.attendeeName}
                      >
                        <Button variant="ghost" size="icon-sm" title="Delete registration">
                          <HugeiconsIcon icon={Delete02Icon} size={16} />
                        </Button>
                      </DeleteRegistrationDialog>
                    </Row>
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
