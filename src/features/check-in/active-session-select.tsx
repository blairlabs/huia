import { useState } from "react";
import { useMutation } from "convex/react";
import { Effect, Result } from "effect";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Row } from "@/components/layout";
import { Text } from "@/components/text";
import { toast, toastError } from "@/lib/toast";
import { runClientEffect } from "@/lib/run-client-effect";
import { checkInMutation } from "@/features/check-in/check-in-mutation";
import { liveCheckInSessions } from "@/shared/check-in-sessions";
import type { CheckInSession } from "@/shared/check-in-sessions";

/** Switch the Event's active Check-in session among live sessions, disabled when fewer than two exist or while a switch is pending. */
export function ActiveSessionSelect({
  id,
  eventId,
  sessions,
  activeSession,
  successMessage,
}: {
  id: string;
  eventId: Id<"events">;
  sessions: readonly CheckInSession[];
  activeSession: CheckInSession;
  successMessage: (sessionName: string) => string;
}) {
  const setActive = useMutation(api.events.checkInSessions.setActive);
  const [switching, setSwitching] = useState(false);

  const selectable = liveCheckInSessions(sessions);
  const options = selectable.map((session) => ({ value: session.id, label: session.name }));

  async function handleSwitch(nextSessionId: string) {
    const next = selectable.find((session) => session.id === nextSessionId);

    if (!next || next.id === activeSession.id) return;

    setSwitching(true);

    const outcome = await runClientEffect(
      checkInMutation("setActiveSession", () => setActive({ eventId, sessionId: next.id })).pipe(
        Effect.ensuring(Effect.sync(() => setSwitching(false))),
      ),
    );

    Result.match(outcome, {
      onSuccess: () => toast.success(successMessage(next.name)),
      onFailure: (failure) =>
        toastError(failure.cause, "Could not switch active session. Try again."),
    });
  }

  return (
    <Select
      items={options}
      value={activeSession.id}
      disabled={switching || options.length <= 1}
      onValueChange={(value) => {
        if (value) void handleSwitch(value);
      }}
    >
      <SelectTrigger id={id} size="sm" className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectPopup align="end">
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}

/** Show the active Check-in session as a selector when the caller allows switching, otherwise as a static badge. */
export function ActiveSessionControl({
  id,
  eventId,
  sessions,
  activeSession,
  canSwitch,
  successMessage,
}: {
  id: string;
  eventId: Id<"events">;
  sessions: readonly CheckInSession[];
  activeSession: CheckInSession;
  canSwitch: boolean;
  successMessage: (sessionName: string) => string;
}) {
  return (
    <Row gap={2} className="min-w-0">
      {canSwitch ? (
        <Label variant="secondary" htmlFor={id} className="max-sm:sr-only">
          Active
        </Label>
      ) : (
        <Text variant="caption" as="span" className="max-sm:sr-only">
          Active
        </Text>
      )}
      {canSwitch ? (
        <div className="w-36 sm:w-40">
          <ActiveSessionSelect
            id={id}
            eventId={eventId}
            sessions={sessions}
            activeSession={activeSession}
            successMessage={successMessage}
          />
        </div>
      ) : (
        <Badge variant="outline" className="max-w-48">
          <span className="truncate" title={activeSession.name}>
            {activeSession.name}
          </span>
        </Badge>
      )}
    </Row>
  );
}
