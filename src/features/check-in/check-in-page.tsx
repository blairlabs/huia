import { useCallback, useState } from "react";
import { useMutation } from "convex/react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { toast, toastError } from "@/lib/toast";
import { PrinterIcon, SearchIcon, UserSearchIcon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Row, Stack } from "@/components/layout";
import {
  SettingsGroup,
  SettingsPage,
  SettingsSection,
} from "@/components/settings/settings-layout";
import { TicketStatusBadge } from "@/features/tickets/ticket-status-badge";
import { Text } from "@/components/text";
import { UndoCheckInDialog } from "@/features/check-in/undo-check-in-dialog";
import { QrScanner } from "@/features/check-in/qr-scanner";
import { useBadgePrint } from "@/features/printables/use-badge-print";
import { useDebouncedValue } from "@tanstack/react-pacer/debouncer";
import { useEvent } from "@/lib/use-event";
import { EmptyState } from "@/components/empty-state";

function ManualLookupEmptyState({ searching }: { searching: boolean }) {
  if (searching) {
    return (
      <EmptyState
        icon={SearchIcon}
        title="No matches"
        description="Try searching by a different name or email."
      />
    );
  }

  return (
    <EmptyState
      icon={UserSearchIcon}
      title="Find a participant"
      description="Search by name or email to find their ticket and check them in."
    />
  );
}

export function CheckInPage() {
  const { eventId } = useEvent();
  const { printCheckInBadge, printingRegistrationId } = useBadgePrint();
  const [search, setSearch] = useState("");
  const [debouncedSearch] = useDebouncedValue(search.trim(), { wait: 250 });

  const { data: matches } = useQuery(
    convexQuery(
      api.registrations.searchForCheckIn,
      debouncedSearch ? { eventId, term: debouncedSearch } : "skip",
    ),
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
    <SettingsPage
      title="Check-in"
      description="Scan a ticket's rolling QR code, or find a participant by name or email."
      autoSave={false}
      className="max-w-none"
    >
      <div className="grid items-start gap-10 lg:grid-cols-2 lg:gap-8">
        <SettingsSection title="Scan QR code">
          <QrScanner onScan={handleScan} />
        </SettingsSection>

        <SettingsSection title="Manual lookup">
          <Input
            aria-label="Search participants"
            placeholder="Search by name or email"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <SettingsGroup>
            {results.length > 0 ? (
              <div className="max-h-96 divide-y overflow-auto">
                {results.map((reg) => {
                  const isCheckedIn = reg.ticket?.checkIn.kind === "checked-in";

                  return (
                    <Row key={reg._id} gap={3} className="flex-wrap justify-between px-4 py-3">
                      <Stack gap={0} className="min-w-0">
                        <Row gap={2} className="flex-wrap">
                          <span className="text-sm font-medium wrap-anywhere">
                            {reg.attendeeName}
                          </span>
                          <TicketStatusBadge restriction={reg.ticket?.restriction} />
                        </Row>
                        <Text variant="caption" as="span" className="wrap-anywhere">
                          {reg.attendeeEmail}
                        </Text>
                      </Stack>
                      <Row gap={2} className="shrink-0">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={
                            !reg.ticket ||
                            Boolean(reg.ticket.restriction) ||
                            printingRegistrationId === reg._id
                          }
                          onClick={() => void printCheckInBadge(reg._id, reg.attendeeName)}
                        >
                          <PrinterIcon />
                          {printingRegistrationId === reg._id ? "Printing…" : "Print badge"}
                        </Button>
                        {isCheckedIn && reg.ticket ? (
                          <UndoCheckInDialog
                            ticketId={reg.ticket._id}
                            attendeeName={reg.attendeeName}
                          >
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={Boolean(reg.ticket.restriction)}
                            >
                              Undo
                            </Button>
                          </UndoCheckInDialog>
                        ) : (
                          <Button
                            size="sm"
                            disabled={!reg.ticket || Boolean(reg.ticket.restriction)}
                            onClick={() => reg.ticket && handleManualCheckIn(reg.ticket._id)}
                          >
                            Check in
                          </Button>
                        )}
                      </Row>
                    </Row>
                  );
                })}
              </div>
            ) : null}
            {isSearching ? (
              <Text variant="muted" className="py-8 text-center">
                Searching…
              </Text>
            ) : null}
            {!isSearching && results.length === 0 ? (
              <ManualLookupEmptyState searching={hasSearch} />
            ) : null}
          </SettingsGroup>
        </SettingsSection>
      </div>
    </SettingsPage>
  );
}
