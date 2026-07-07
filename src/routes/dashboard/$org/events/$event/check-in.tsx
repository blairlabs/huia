import { useCallback, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { CheckInSkeleton } from "@/components/dashboard/skeletons";
import { UndoCheckInDialog } from "@/components/dashboard/undo-check-in-dialog";
import { QrScanner } from "@/components/dashboard/qr-scanner";
import { toastError } from "@/lib/toast";
import { useEvent } from "@/lib/use-event";

export const Route = createFileRoute("/dashboard/$org/events/$event/check-in")({
  component: CheckIn,
});

function ManualLookupEmptyState({
  hasRegistrations,
  hasSearch,
}: {
  hasRegistrations: boolean;
  hasSearch: boolean;
}) {
  if (hasRegistrations || hasSearch) {
    return (
      <Empty className="py-8">
        <EmptyHeader>
          <EmptyTitle>No matches</EmptyTitle>
          <EmptyDescription>Try searching by a different name or email.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <Empty className="py-8">
      <EmptyHeader>
        <EmptyTitle>No registrations yet</EmptyTitle>
        <EmptyDescription>Registrations will appear here when attendees sign up.</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

function CheckIn() {
  const { eventId } = useEvent();
  const registrations = useQuery(api.registrations.listForEvent, { eventId });
  const checkInWithRollingQr = useMutation(api.tickets.checkInWithRollingQr);
  const checkInByTicketId = useMutation(api.tickets.checkInByTicketId);
  const [search, setSearch] = useState("");

  const handleScan = useCallback(
    async (value: string) => {
      try {
        const res = await checkInWithRollingQr({ eventId, payload: value });
        if (res.alreadyCheckedIn) toast.info("Already checked in");
        else toast.success("Checked in");
      } catch (err) {
        toastError(err, "Check-in failed");
      }
    },
    [checkInWithRollingQr, eventId],
  );

  const handleManualCheckIn = useCallback(
    async (ticketId: Id<"tickets">) => {
      try {
        const res = await checkInByTicketId({ eventId, ticketId });
        if (res.alreadyCheckedIn) toast.info("Already checked in");
        else toast.success("Checked in");
      } catch (err) {
        toastError(err, "Check-in failed");
      }
    },
    [checkInByTicketId, eventId],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const regs = registrations ?? [];
    if (!q) return regs;
    return regs.filter(
      (r) => r.attendeeName.toLowerCase().includes(q) || r.attendeeEmail.toLowerCase().includes(q),
    );
  }, [registrations, search]);

  const isLoading = registrations === undefined;

  if (isLoading) return <CheckInSkeleton />;

  const hasRegistrations = registrations.length > 0;
  const hasSearch = search.trim().length > 0;

  return (
    <Stack gap={6}>
      <Text variant="title">Check-in</Text>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Scan QR code</CardTitle>
          </CardHeader>
          <CardContent>
            <QrScanner onScan={handleScan} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Manual lookup</CardTitle>
          </CardHeader>
          <CardContent>
            <Stack gap={3}>
              <Input
                placeholder="Search by name or email"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <Stack gap={2} className="max-h-96 overflow-auto">
                {filtered.map((reg) => {
                  const isCheckedIn = Boolean(reg.ticket?.checkedInAt);

                  return (
                    <Row key={reg._id} className="justify-between rounded-md border p-2">
                      <Stack gap={0}>
                        <span className="text-sm font-medium">{reg.attendeeName}</span>
                        <span className="text-xs text-muted-foreground">{reg.attendeeEmail}</span>
                      </Stack>
                      {isCheckedIn && reg.ticket ? (
                        <UndoCheckInDialog
                          ticketId={reg.ticket._id}
                          attendeeName={reg.attendeeName}
                        >
                          <Button variant="outline" size="sm">
                            Undo
                          </Button>
                        </UndoCheckInDialog>
                      ) : (
                        <Button
                          size="sm"
                          onClick={() => reg.ticket && handleManualCheckIn(reg.ticket._id)}
                        >
                          Check in
                        </Button>
                      )}
                    </Row>
                  );
                })}
                {filtered.length === 0 ? (
                  <ManualLookupEmptyState
                    hasRegistrations={hasRegistrations}
                    hasSearch={hasSearch}
                  />
                ) : null}
              </Stack>
            </Stack>
          </CardContent>
        </Card>
      </div>
    </Stack>
  );
}
