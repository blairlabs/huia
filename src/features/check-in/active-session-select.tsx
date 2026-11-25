import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast, toastError } from "@/lib/toast";
import { liveCheckInSessions, type CheckInSession } from "@/shared/check-in-sessions";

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

    try {
      await setActive({ eventId, sessionId: next.id });
      toast.success(successMessage(next.name));
    } catch (err) {
      toastError(err, "Could not switch active session");
    } finally {
      setSwitching(false);
    }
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
