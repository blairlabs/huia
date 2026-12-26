import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { AutoSaveTextarea } from "@/components/settings/auto-save-controls";
import {
  SettingsGroup,
  SettingsPage,
  SettingsRow,
  SettingsSection,
} from "@/components/settings/settings-layout";
import type { EventDoc } from "@/lib/convex-queries";
import {
  DEFAULT_WAITLIST_CONFIRMATION_TEXT,
  waitlistConfirmationTextSchema,
} from "@/shared/events";
import { schemaValidator } from "@/lib/schema-validator";

const validateWaitlistConfirmationText = schemaValidator(waitlistConfirmationTextSchema);

/** Waitlist settings for editing the confirmation text shown after joining a Waitlist; an empty value clears the override so the default copy is used. */
export function EventWaitlistSettings({ event }: { event: EventDoc }) {
  const update = useMutation(api.events.edit.update);

  return (
    <SettingsPage
      title="Waitlist confirmation"
      description="What people see when they join the waitlist."
    >
      <SettingsSection title="Confirmation">
        <SettingsGroup>
          <SettingsRow label="Confirmation text" htmlFor="waitlist-confirmation" control="block">
            <AutoSaveTextarea
              id="waitlist-confirmation"
              rows={4}
              value={event.waitlistConfirmationText ?? ""}
              placeholder={DEFAULT_WAITLIST_CONFIRMATION_TEXT}
              errorLabel="Could not save the confirmation text. Try again."
              validate={validateWaitlistConfirmationText}
              onSave={(value) =>
                update({ eventId: event._id, waitlistConfirmationText: value || null })
              }
            />
          </SettingsRow>
        </SettingsGroup>
      </SettingsSection>
    </SettingsPage>
  );
}
