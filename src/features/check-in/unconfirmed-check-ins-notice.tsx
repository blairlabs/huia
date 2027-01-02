import { useCallback, useEffect } from "react";
import { convexQuery } from "@convex-dev/react-query";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/convex/_generated/api";
import { Row } from "@/components/layout";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  forgetCheckIns,
  isSameCheckIn,
  unconfirmedCheckInsQuery,
} from "@/features/check-in/unconfirmed-check-ins";
import type { TicketSession } from "@/features/check-in/unconfirmed-check-ins";
import type { EventDoc } from "@/lib/convex-queries";
import { findCheckInSession, isMultiSessionEvent } from "@/shared/check-in-sessions";

/** After a reload, tells the Admin or Helper whose Check-ins in this tab were never recorded. The server says which, and recorded ones are forgotten. */
export function UnconfirmedCheckInsNotice({
  event,
  userId,
  onLookUp,
}: {
  event: EventDoc;
  userId: string;
  onLookUp: (attendeeName: string) => void;
}) {
  const queryClient = useQueryClient();
  const { data: unconfirmed } = useQuery(unconfirmedCheckInsQuery(userId, event._id));

  const { data: missing, isPlaceholderData } = useQuery({
    ...convexQuery(
      api.registrations.missingCheckIns,
      unconfirmed?.length
        ? {
            eventId: event._id,
            checkIns: unconfirmed.map(({ ticketId, sessionId }) => ({ ticketId, sessionId })),
          }
        : "skip",
    ),
    placeholderData: keepPreviousData,
  });

  const keepOnly = useCallback(
    (kept: readonly TicketSession[]) => {
      const { queryKey } = unconfirmedCheckInsQuery(userId, event._id);
      const isKept = (checkIn: TicketSession) => kept.some((one) => isSameCheckIn(one, checkIn));

      forgetCheckIns(unconfirmed?.filter((checkIn) => !isKept(checkIn)) ?? []);
      queryClient.setQueryData(queryKey, unconfirmed?.filter(isKept));
    },
    [event._id, queryClient, unconfirmed, userId],
  );

  useEffect(() => {
    if (missing && !isPlaceholderData && missing.length !== unconfirmed?.length) keepOnly(missing);
  }, [isPlaceholderData, keepOnly, missing, unconfirmed]);

  if (!unconfirmed?.length) return null;

  const rows = missing?.filter(
    (one, index) =>
      unconfirmed.some((checkIn) => isSameCheckIn(checkIn, one)) &&
      missing.findIndex((other) => isSameCheckIn(other, one)) === index,
  );

  if (rows?.length === 0) return null;

  const sessionLabel = (sessionId: string) => {
    if (!isMultiSessionEvent(event)) return "";
    const name = findCheckInSession(event.checkInSessions, sessionId)?.name ?? "deleted session";

    return sessionId === event.activeCheckInSessionId
      ? ` (${name})`
      : ` (${name}, not the active session)`;
  };

  return (
    <Alert variant="warning">
      <AlertTitle>
        {rows ? "Not checked in" : "Some check-ins may not have gone through"}
      </AlertTitle>
      <AlertDescription>
        {rows
          ? "Huia reloaded before these check-ins were confirmed. Scan the ticket again or look the person up."
          : "Huia reloaded before they were confirmed. Waiting for the connection to check."}
        {rows?.map(({ attendeeName, ...checkIn }) => (
          <Row key={`${checkIn.ticketId}:${checkIn.sessionId}`} className="justify-between">
            <span className="min-w-0 font-medium wrap-anywhere text-foreground">
              {attendeeName ?? "A ticket that isn't for this event"}
              {sessionLabel(checkIn.sessionId)}
            </span>
            <Row gap={1} className="shrink-0">
              {attendeeName ? (
                <Button variant="outline" size="sm" onClick={() => onLookUp(attendeeName)}>
                  Look up
                </Button>
              ) : null}
              <Button
                variant="ghost"
                size="sm"
                onClick={() => keepOnly(rows.filter((one) => !isSameCheckIn(one, checkIn)))}
              >
                Dismiss
              </Button>
            </Row>
          </Row>
        ))}
      </AlertDescription>
    </Alert>
  );
}
