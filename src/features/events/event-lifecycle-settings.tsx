import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  SettingsGroup,
  SettingsPage,
  SettingsRow,
  SettingsSection,
} from "@/components/settings/settings-layout";
import { EventPreviewLink } from "@/features/events/event-preview-link";
import { eventStatusLabel } from "@/features/events/event-status";
import { toast, toastError } from "@/lib/toast";
import type { EventDoc } from "@/lib/convex-queries";
import { deriveEventLifecycle, nextEventStatuses } from "@/shared/event-status";

function EventStatusControl({
  event,
  canManageEvent,
}: {
  event: EventDoc;
  canManageEvent: boolean;
}) {
  const setStatus = useMutation(api.events.lifecycle.setStatus);

  const [selectedStatus, setSelectedStatus] = useState(event.status);
  const [saving, setSaving] = useState(false);

  const options = [event.status, ...nextEventStatuses(event.status)].map((value) => ({
    value,
    label: eventStatusLabel(value),
  }));

  const canSave = canManageEvent && !saving && selectedStatus !== event.status;

  async function saveStatus() {
    if (!canSave) return;

    setSaving(true);

    try {
      await setStatus({ eventId: event._id, from: event.status, status: selectedStatus });
      toast.success("Event status updated");
    } catch (cause) {
      toastError(cause, "Could not update event status. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex w-full gap-2">
      <Select
        items={options}
        value={selectedStatus}
        disabled={!canManageEvent || saving}
        onValueChange={(value) => {
          const next = options.find((option) => option.value === value);

          if (next) setSelectedStatus(next.value);
        }}
      >
        <SelectTrigger id="event-status" size="sm" className="min-w-0 flex-1">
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
      <Button size="sm" onClick={() => void saveStatus()} disabled={!canSave}>
        {saving ? "Updating…" : "Update"}
      </Button>
    </div>
  );
}

/** Lifecycle settings for changing an Event's status among legal transitions and managing its preview link while available; without manage access, status changes are disabled and preview controls are hidden. */
export function EventLifecycleSettings({
  event,
  canManageEvent,
}: {
  event: EventDoc;
  canManageEvent: boolean;
}) {
  const lifecycle = deriveEventLifecycle(event.status);

  const statusDescription =
    event.status === "waitlist" ? "Waitlist events can only move to open." : undefined;

  return (
    <SettingsPage
      title="Lifecycle"
      description="Where the event is in its life, from draft to closed."
      autoSave={false}
    >
      <SettingsSection title="Status">
        <SettingsGroup>
          <SettingsRow label="Status" htmlFor="event-status" description={statusDescription}>
            <EventStatusControl key={event.status} event={event} canManageEvent={canManageEvent} />
          </SettingsRow>
          {canManageEvent && lifecycle.previewLinkAvailable ? (
            <SettingsRow label="Preview link" control="block">
              <EventPreviewLink
                eventId={event._id}
                eventSlug={event.slug}
                previewToken={event.previewToken}
              />
            </SettingsRow>
          ) : null}
        </SettingsGroup>
      </SettingsSection>
    </SettingsPage>
  );
}
