import { useCallback, useState } from "react";
import { useMutation } from "convex/react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import type { FunctionReturnType } from "convex/server";
import { toast, toastError } from "@/lib/toast";
import { CheckIcon, PrinterIcon, SearchIcon, UserSearchIcon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Row, Stack } from "@/components/layout";
import {
  SettingsGroup,
  SettingsPage,
  SettingsRow,
  SettingsSection,
} from "@/components/settings/settings-layout";
import { TicketStatusBadge } from "@/features/tickets/ticket-status-badge";
import { Text } from "@/components/text";
import { ActiveSessionSelect } from "@/features/check-in/active-session-select";
import {
  UndoCheckInDialog,
  type UndoCheckInTarget,
} from "@/features/check-in/undo-check-in-dialog";
import { QrScanner } from "@/features/check-in/qr-scanner";
import { useBadgePrint } from "@/features/badges/use-badge-print";
import { useDebouncedValue } from "@tanstack/react-pacer/debouncer";
import { useEvent } from "@/lib/use-event";
import { useOrg } from "@/lib/use-org";
import { EmptyState } from "@/components/empty-state";
import {
  checkInSessionLabel,
  getActiveCheckInSession,
  isMultiSessionEvent,
  isTicketCheckedInForSession,
  type CheckInSession,
} from "@/shared/check-in-sessions";

type CheckInSearchMatch = FunctionReturnType<typeof api.registrations.searchForCheckIn>[number];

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

function ActiveSessionBanner({
  eventId,
  sessions,
  activeSession,
  canSwitch,
}: {
  eventId: Id<"events">;
  sessions: readonly CheckInSession[];
  activeSession: CheckInSession;
  canSwitch: boolean;
}) {
  return (
    <SettingsGroup>
      <SettingsRow
        label="Active session"
        htmlFor={canSwitch ? "check-in-active-session" : undefined}
        description={
          canSwitch
            ? `${activeSession.checkedInCount} checked in. Applies to all door scanners.`
            : `${activeSession.checkedInCount} checked in.`
        }
      >
        {canSwitch ? (
          <ActiveSessionSelect
            id="check-in-active-session"
            eventId={eventId}
            sessions={sessions}
            activeSession={activeSession}
            successMessage={(name) => `Switched active session to ${name}`}
          />
        ) : (
          <Row gap={2} className="sm:justify-end">
            <Badge variant="success" size="lg" className="max-w-56">
              <span className="truncate" title={activeSession.name}>
                {activeSession.name}
              </span>
            </Badge>
          </Row>
        )}
      </SettingsRow>
    </SettingsGroup>
  );
}

function ManualLookupRow({
  reg,
  activeSession,
  otherSessions,
  multiSession,
  printing,
  onPrint,
  onCheckIn,
}: {
  reg: CheckInSearchMatch;
  activeSession: CheckInSession | null;
  otherSessions: readonly CheckInSession[];
  multiSession: boolean;
  printing: boolean;
  onPrint: () => void;
  onCheckIn: (ticketId: Id<"tickets">, expectedSessionId?: string) => void;
}) {
  const [undoOpen, setUndoOpen] = useState(false);

  const [undoTarget, setUndoTarget] = useState<UndoCheckInTarget>({
    sessionName: multiSession && activeSession ? activeSession.name : undefined,
    expectedSessionId: activeSession?.id,
  });

  const isCheckedIn = activeSession
    ? isTicketCheckedInForSession(reg.ticket?.checkIns, activeSession.id)
    : false;

  const sessionName = multiSession && activeSession ? activeSession.name : undefined;
  const expectedSessionId = activeSession?.id;
  const restricted = Boolean(reg.ticket?.restriction);

  return (
    <Row gap={3} className="flex-wrap justify-between px-4 py-3">
      <Stack gap={0} className="min-w-0">
        <Row gap={2} className="flex-wrap">
          <span className="text-sm font-medium wrap-anywhere">{reg.attendeeName}</span>
          <TicketStatusBadge restriction={reg.ticket?.restriction} />
        </Row>
        <Text variant="caption" as="span" className="wrap-anywhere">
          {reg.attendeeEmail}
        </Text>
        {otherSessions.length > 0 ? (
          <Row gap={1} className="mt-1.5 flex-wrap">
            {otherSessions.map((session) => {
              const attended = isTicketCheckedInForSession(reg.ticket?.checkIns, session.id);
              const label = checkInSessionLabel(session);

              return (
                <Badge
                  key={session.id}
                  size="sm"
                  variant={attended ? "success" : "outline"}
                  className="max-w-44"
                  aria-label={`${label}: ${attended ? "Checked in" : "Not checked in"}`}
                >
                  {attended ? <CheckIcon aria-hidden /> : null}
                  <span className="truncate" title={label}>
                    {label}
                  </span>
                </Badge>
              );
            })}
          </Row>
        ) : null}
      </Stack>
      <Row gap={2} className="shrink-0">
        <Button
          variant="outline"
          size="sm"
          disabled={!reg.ticket || restricted || printing}
          onClick={onPrint}
        >
          <PrinterIcon />
          {printing ? "Printing…" : "Print badge"}
        </Button>
        {isCheckedIn && reg.ticket ? (
          <Button
            variant="outline"
            size="sm"
            disabled={restricted}
            onClick={() => {
              setUndoTarget({ sessionName, expectedSessionId });
              setUndoOpen(true);
            }}
          >
            Undo
          </Button>
        ) : (
          <Button
            size="sm"
            disabled={!reg.ticket || restricted}
            onClick={() => reg.ticket && onCheckIn(reg.ticket._id, expectedSessionId)}
          >
            Check in
          </Button>
        )}
        {reg.ticket ? (
          <UndoCheckInDialog
            ticketId={reg.ticket._id}
            attendeeName={reg.attendeeName}
            target={undoTarget}
            open={undoOpen}
            onOpenChange={setUndoOpen}
          />
        ) : null}
      </Row>
    </Row>
  );
}

function ManualLookupPanel({
  search,
  onSearchChange,
  hasSearch,
  isSearching,
  results,
  activeSession,
  otherSessions,
  multiSession,
  printingRegistrationId,
  onPrint,
  onCheckIn,
}: {
  search: string;
  onSearchChange: (next: string) => void;
  hasSearch: boolean;
  isSearching: boolean;
  results: CheckInSearchMatch[];
  activeSession: CheckInSession | null;
  otherSessions: readonly CheckInSession[];
  multiSession: boolean;
  printingRegistrationId: Id<"registrations"> | null;
  onPrint: (registrationId: Id<"registrations">, attendeeName: string) => void;
  onCheckIn: (ticketId: Id<"tickets">, expectedSessionId?: string) => void;
}) {
  return (
    <SettingsSection title="Manual lookup">
      <Input
        aria-label="Search participants"
        placeholder="Search by name or email"
        value={search}
        onChange={(e) => onSearchChange(e.target.value)}
      />
      <SettingsGroup>
        {results.length > 0 ? (
          <div className="max-h-96 divide-y overflow-auto">
            {results.map((reg) => (
              <ManualLookupRow
                key={reg._id}
                reg={reg}
                activeSession={activeSession}
                otherSessions={otherSessions}
                multiSession={multiSession}
                printing={printingRegistrationId === reg._id}
                onPrint={() => onPrint(reg._id, reg.attendeeName)}
                onCheckIn={onCheckIn}
              />
            ))}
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
  );
}

function checkInToastMessage(result: {
  alreadyCheckedIn: boolean;
  sessionName: string;
  isMultiSession: boolean;
}): string {
  if (result.isMultiSession) {
    return result.alreadyCheckedIn
      ? `Already checked in to ${result.sessionName}`
      : `Checked in to ${result.sessionName}`;
  }

  return result.alreadyCheckedIn ? "Already checked in" : "Checked in";
}

export function CheckInPage() {
  const { eventId, event } = useEvent();
  const { can } = useOrg();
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

  const multiSession = event ? isMultiSessionEvent(event) : false;
  const activeSession = event ? getActiveCheckInSession(event) : null;

  const otherSessions =
    event && activeSession && multiSession
      ? event.checkInSessions.filter((session) => session.id !== activeSession.id)
      : [];

  const activeSessionId = activeSession?.id;

  const handleScan = useCallback(
    async (value: string) => {
      try {
        const res = await checkInWithRollingQr({
          eventId,
          payload: value,
          expectedSessionId: activeSessionId,
        });

        const message = checkInToastMessage(res);

        if (res.alreadyCheckedIn) toast.info(message);
        else toast.success(message);
      } catch (err) {
        toastError(err, "Check-in failed");
      }
    },
    [activeSessionId, checkInWithRollingQr, eventId],
  );

  const handleManualCheckIn = useCallback(
    async (ticketId: Id<"tickets">, expectedSessionId?: string) => {
      try {
        const res = await checkInByTicketId({ eventId, ticketId, expectedSessionId });
        const message = checkInToastMessage(res);

        if (res.alreadyCheckedIn) toast.info(message);
        else toast.success(message);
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
      {multiSession && event && activeSession ? (
        <ActiveSessionBanner
          eventId={eventId}
          sessions={event.checkInSessions}
          activeSession={activeSession}
          canSwitch={can("events:manage")}
        />
      ) : null}

      <div className="grid items-start gap-10 lg:grid-cols-2 lg:gap-8">
        <SettingsSection title="Scan QR code">
          <QrScanner onScan={handleScan} />
        </SettingsSection>

        <ManualLookupPanel
          search={search}
          onSearchChange={setSearch}
          hasSearch={hasSearch}
          isSearching={isSearching}
          results={results}
          activeSession={activeSession}
          otherSessions={otherSessions}
          multiSession={multiSession}
          printingRegistrationId={printingRegistrationId}
          onPrint={(registrationId, attendeeName) =>
            void printCheckInBadge(registrationId, attendeeName)
          }
          onCheckIn={(ticketId, expectedSessionId) =>
            void handleManualCheckIn(ticketId, expectedSessionId)
          }
        />
      </div>
    </SettingsPage>
  );
}
