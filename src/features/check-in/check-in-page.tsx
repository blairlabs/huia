import { useCallback, useState } from "react";
import { useMutation } from "convex/react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import { PrinterIcon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { UndoCheckInDialog } from "@/features/check-in/undo-check-in-dialog";
import { QrScanner } from "@/features/check-in/qr-scanner";
import { CheckInListCard } from "@/features/printables/check-in-list-card";
import { useBadgePrint } from "@/features/printables/use-badge-print";
import { toastError } from "@/lib/toast";
import { useDebouncedValue } from "@/features/check-in/use-debounced-value";
import { useEvent } from "@/lib/use-event";

function ManualLookupEmptyState({ searching }: { searching: boolean }) {
  if (searching) {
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
        <EmptyTitle>Find a participant</EmptyTitle>
        <EmptyDescription>
          Search by name or email to find their ticket and check them in.
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

export function CheckInPage() {
  const { eventId, event } = useEvent();
  const { printBadge, printingRegistrationId } = useBadgePrint(eventId);
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search.trim(), 250);

  const { data: matches } = useQuery(
    convexQuery(
      api.registrations.searchForEvent,
      debouncedSearch ? { eventId, term: debouncedSearch } : "skip",
    ),
  );

  const { data: registrations } = useQuery(
    convexQuery(api.registrations.listForEvent, { eventId }),
  );

  const { data: fields } = useQuery(
    convexQuery(api.participantFields.listForParticipantTable, { eventId }),
  );

  const checkInWithRollingQr = useMutation(api.tickets.checkInWithRollingQr);
  const checkInByTicketId = useMutation(api.tickets.checkInByTicketId);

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

  const hasSearch = debouncedSearch.length > 0;
  const isSearching = hasSearch && matches === undefined;
  const results = matches ?? [];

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
                {results.map((reg) => {
                  const isCheckedIn = Boolean(reg.ticket?.checkedInAt);

                  return (
                    <Row key={reg._id} className="justify-between rounded-md border p-2">
                      <Stack gap={0} className="min-w-0">
                        <span className="text-sm font-medium">{reg.attendeeName}</span>
                        <span className="text-xs text-muted-foreground">{reg.attendeeEmail}</span>
                      </Stack>
                      <Row gap={2} className="shrink-0">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={!reg.ticket || printingRegistrationId === reg._id}
                          onClick={() => void printBadge(reg)}
                        >
                          <HugeiconsIcon icon={PrinterIcon} size={14} />
                          {printingRegistrationId === reg._id ? "Printing…" : "Print badge"}
                        </Button>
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
                            disabled={!reg.ticket}
                            onClick={() => reg.ticket && handleManualCheckIn(reg.ticket._id)}
                          >
                            Check in
                          </Button>
                        )}
                      </Row>
                    </Row>
                  );
                })}
                {isSearching ? (
                  <Text variant="muted" className="py-8 text-center">
                    Searching…
                  </Text>
                ) : results.length === 0 ? (
                  <ManualLookupEmptyState searching={hasSearch} />
                ) : null}
              </Stack>
            </Stack>
          </CardContent>
        </Card>
      </div>

      {event && registrations && fields ? (
        <CheckInListCard event={event} registrations={registrations.rows} fields={fields} />
      ) : null}
    </Stack>
  );
}
