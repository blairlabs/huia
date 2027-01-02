import { useCallback, useRef, useState } from "react";
import type { Ref } from "react";
import { notFound } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import { useQuery } from "@tanstack/react-query";
import type { FunctionReturnType } from "convex/server";
import { Result } from "effect";
import { toast, toastError } from "@/lib/toast";
import { clientRequest, runClientEffect } from "@/lib/run-client-effect";
import { PrinterIcon, SearchIcon, UserSearchIcon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Row, Stack } from "@/components/layout";
import { PageLoading } from "@/components/page-loading";
import { SettingsGroup, SettingsSection } from "@/components/settings/settings-layout";
import { ContentPage } from "@/components/content-page";
import { CopyTextButton } from "@/components/copy-text-button";
import { TicketStatusBadge } from "@/features/tickets/ticket-status-badge";
import { Text } from "@/components/text";
import { checkInSearchQuery } from "@/features/check-in/check-in-search-query";
import { ActiveSessionControl } from "@/features/check-in/active-session-select";
import { DoorListButton } from "@/features/door-list/door-list-button";
import { announceWaitingCheckIn } from "@/features/check-in/announce-waiting-check-in";
import { noteUntilAnswered } from "@/features/check-in/unconfirmed-check-ins";
import { UnconfirmedCheckInsNotice } from "@/features/check-in/unconfirmed-check-ins-notice";
import { UndoCheckInDialog } from "@/features/check-in/undo-check-in-dialog";
import type { UndoCheckInTarget } from "@/features/check-in/undo-check-in-dialog";
import { QrScanner } from "@/features/check-in/qr-scanner";
import { useBadgePrint } from "@/features/badges/use-badge-print";
import { useDebouncedValue } from "@tanstack/react-pacer/debouncer";
import { currentUserQuery } from "@/lib/convex-queries";
import { useEvent } from "@/lib/use-event";
import { useOrg } from "@/lib/use-org";
import { EmptyState } from "@/components/empty-state";
import { getActiveCheckInSession, isMultiSessionEvent } from "@/shared/check-in-sessions";
import type { CheckInSession } from "@/shared/check-in-sessions";
import { parseRollingTicketPayload } from "@/shared/rolling-ticket-payload";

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

  return <EmptyState icon={UserSearchIcon} title="Find a participant" />;
}

function ManualLookupRow({
  reg,
  activeSession,
  multiSession,
  printing,
  onPrint,
  onCheckIn,
}: {
  reg: CheckInSearchMatch;
  activeSession: CheckInSession | null;
  multiSession: boolean;
  printing: boolean;
  onPrint: () => void;
  onCheckIn: (ticketId: Id<"tickets">, attendeeName: string, expectedSessionId?: string) => void;
}) {
  const [undoOpen, setUndoOpen] = useState(false);

  const [undoTarget, setUndoTarget] = useState<UndoCheckInTarget>({});

  const isCheckedIn = reg.ticket?.activeSessionCheckedIn === true;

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
        <CopyTextButton
          masked
          subject="email address"
          value={reg.attendeeEmail}
          className="wrap-anywhere whitespace-normal text-left text-xs sm:text-xs"
        />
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
            onClick={() =>
              reg.ticket && onCheckIn(reg.ticket._id, reg.attendeeName, expectedSessionId)
            }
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
  searchRef,
  search,
  onSearchChange,
  hasSearch,
  isSearching,
  results,
  activeSession,
  multiSession,
  printingRegistrationId,
  onPrint,
  onCheckIn,
}: {
  searchRef: Ref<HTMLInputElement>;
  search: string;
  onSearchChange: (next: string) => void;
  hasSearch: boolean;
  isSearching: boolean;
  results: CheckInSearchMatch[];
  activeSession: CheckInSession | null;
  multiSession: boolean;
  printingRegistrationId: Id<"registrations"> | null;
  onPrint: (registrationId: Id<"registrations">, attendeeName: string) => void;
  onCheckIn: (ticketId: Id<"tickets">, attendeeName: string, expectedSessionId?: string) => void;
}) {
  return (
    <SettingsSection title="Manual lookup">
      <Input
        ref={searchRef}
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

type CheckInResult = FunctionReturnType<typeof api.tickets.checkInByTicketId>;

/** Runs a check-in mutation, says when it is still waiting, and toasts its outcome, or the reason it failed. Returns whether it succeeded. */
async function checkInAndToast(call: () => Promise<CheckInResult>, attendeeName?: string) {
  const outcome = await runClientEffect(announceWaitingCheckIn(clientRequest(call), attendeeName));

  Result.match(outcome, {
    onSuccess: (result) => {
      const message = checkInToastMessage(result);

      if (result.alreadyCheckedIn) toast.info(message);
      else toast.success(message);
    },
    onFailure: (failure) => toastError(failure.cause, "Check-in failed. Try again."),
  });

  return Result.isSuccess(outcome);
}

/** Render the Event check-in screen with rolling QR scanning and manual participant lookup for the active Check-in session. */
export function CheckInPage() {
  const { eventId, event } = useEvent();
  const { can } = useOrg();
  const userId = useQuery(currentUserQuery()).data?._id;
  const searchRef = useRef<HTMLInputElement>(null);
  const { printCheckInBadge, printingRegistrationId } = useBadgePrint();
  const [search, setSearch] = useState("");
  const [debouncedSearch] = useDebouncedValue(search.trim(), { wait: 250 });

  const { data: matches } = useQuery(checkInSearchQuery(eventId, debouncedSearch));

  const checkInWithRollingQr = useMutation(api.tickets.checkInWithRollingQr);
  const checkInByTicketId = useMutation(api.tickets.checkInByTicketId);

  const multiSession = event ? isMultiSessionEvent(event) : false;
  const activeSession = event ? getActiveCheckInSession(event) : null;

  const activeSessionId = activeSession?.id;

  const handleScan = useCallback(
    (value: string) =>
      checkInAndToast(() =>
        noteUntilAnswered(
          {
            userId,
            eventId,
            sessionId: activeSessionId,
            ticketId: Result.getOrUndefined(parseRollingTicketPayload(value))?.ticketId,
          },
          () =>
            checkInWithRollingQr({ eventId, payload: value, expectedSessionId: activeSessionId }),
        ),
      ),
    [activeSessionId, checkInWithRollingQr, eventId, userId],
  );

  const handleManualCheckIn = useCallback(
    (ticketId: Id<"tickets">, attendeeName: string, expectedSessionId?: string) =>
      checkInAndToast(
        () =>
          noteUntilAnswered({ userId, eventId, sessionId: expectedSessionId, ticketId }, () =>
            checkInByTicketId({ eventId, ticketId, expectedSessionId }),
          ),
        attendeeName,
      ),
    [checkInByTicketId, eventId, userId],
  );

  if (event === null) throw notFound();

  if (event === undefined) return <PageLoading label="Loading check-in" />;

  const hasSearch = debouncedSearch.length > 0;
  const isSearching = hasSearch && matches === undefined;
  const results = matches ?? [];

  return (
    <ContentPage
      title="Check-in"
      description={
        <Text variant="muted">
          Scan a ticket's rolling QR code, or find a participant by name or email.
        </Text>
      }
      action={
        <Row gap={2} className="flex-wrap justify-end">
          <DoorListButton event={event} />
          {multiSession && activeSession ? (
            <ActiveSessionControl
              id="check-in-active-session"
              eventId={eventId}
              sessions={event.checkInSessions}
              activeSession={activeSession}
              canSwitch={can("events:manage")}
              successMessage={(name) => `Switched active session to ${name}`}
            />
          ) : null}
        </Row>
      }
    >
      {userId ? (
        <UnconfirmedCheckInsNotice
          event={event}
          userId={userId}
          onLookUp={(attendeeName) => {
            setSearch(attendeeName);
            searchRef.current?.scrollIntoView({ block: "center" });
          }}
        />
      ) : null}
      <div className="grid items-start gap-10 lg:grid-cols-2 lg:gap-8">
        <SettingsSection title="Scan QR code">
          <QrScanner onScan={handleScan} />
        </SettingsSection>

        <ManualLookupPanel
          searchRef={searchRef}
          search={search}
          onSearchChange={setSearch}
          hasSearch={hasSearch}
          isSearching={isSearching}
          results={results}
          activeSession={activeSession}
          multiSession={multiSession}
          printingRegistrationId={printingRegistrationId}
          onPrint={(registrationId, attendeeName) =>
            void printCheckInBadge(registrationId, attendeeName)
          }
          onCheckIn={(ticketId, attendeeName, expectedSessionId) =>
            void handleManualCheckIn(ticketId, attendeeName, expectedSessionId)
          }
        />
      </div>
    </ContentPage>
  );
}
