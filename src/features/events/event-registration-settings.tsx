import { useState } from "react";
import { useMutation } from "convex/react";
import { convexQuery } from "@convex-dev/react-query";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { TextLink } from "@/components/text-link";
import { Text } from "@/components/text";
import { api } from "@/convex/_generated/api";
import { FieldHint } from "@/components/ui/field-hint";
import { Switch } from "@/components/ui/switch";
import { useAutoSave } from "@/components/settings/auto-save-state";
import { AutoSaveNumber, AutoSaveSwitch } from "@/components/settings/auto-save-controls";
import {
  SettingsGroup,
  SettingsPage,
  SettingsRow,
  SettingsSection,
} from "@/components/settings/settings-layout";
import { ParticipantFieldsManager } from "@/features/events/participant-fields-manager";
import type { EventDoc } from "@/lib/convex-queries";
import { MAX_EVENT_CAPACITY } from "@/shared/limits";
import { capacityLimitSchema } from "@/shared/events";
import { schemaValidator } from "@/lib/schema-validator";

const validateCapacityLimit = schemaValidator(capacityLimitSchema);

function RegistrationLimitsSection({ event }: { event: EventDoc }) {
  const update = useMutation(api.events.edit.update);
  const save = useAutoSave();
  const hasLimit = event.capacity > 0;
  const [wantsLimit, setWantsLimit] = useState(hasLimit);
  const showCapacity = hasLimit || wantsLimit;

  async function toggleLimit(next: boolean) {
    setWantsLimit(next);

    if (!next && hasLimit) {
      await save(() => update({ eventId: event._id, capacity: 0 }), {
        errorLabel: "Could not remove the capacity limit. Try again.",
      });
    }
  }

  return (
    <SettingsSection title="Limits">
      <SettingsGroup>
        <SettingsRow
          label="Allow multiple registrations per email"
          htmlFor="allow-multiple-registrations-per-email"
          description="Let several registrations share one email, such as a parent registering two children."
          control="compact"
        >
          <AutoSaveSwitch
            id="allow-multiple-registrations-per-email"
            checked={event.allowMultipleRegistrationsPerEmail}
            errorLabel="Could not save the setting. Try again."
            onSave={(allowMultipleRegistrationsPerEmail) =>
              update({ eventId: event._id, allowMultipleRegistrationsPerEmail })
            }
          />
        </SettingsRow>
        <SettingsRow
          label="Limit capacity"
          htmlFor="limit-capacity"
          hint={
            <FieldHint tone="warning" label="Warning about seat holds">
              A paid checkout in progress holds a spot until it's paid or expires (about 35
              minutes).
            </FieldHint>
          }
          control="compact"
        >
          <Switch
            id="limit-capacity"
            checked={showCapacity}
            onCheckedChange={(next) => void toggleLimit(next)}
          />
        </SettingsRow>
        {showCapacity ? (
          <SettingsRow
            label="Capacity"
            htmlFor="capacity"
            control="narrow"
            hint={
              <FieldHint tone="warning" label="Warning about lowering capacity">
                Lowering it doesn't cancel checkouts already in progress.
              </FieldHint>
            }
          >
            <AutoSaveNumber
              id="capacity"
              value={hasLimit ? event.capacity : null}
              min={1}
              max={MAX_EVENT_CAPACITY}
              step={1}
              errorLabel="Could not save the capacity. Try again."
              validate={(value) => validateCapacityLimit(value ?? Number.NaN)}
              onSave={(capacity) => update({ eventId: event._id, capacity: capacity ?? 0 })}
            />
          </SettingsRow>
        ) : null}
      </SettingsGroup>
    </SettingsSection>
  );
}

const ALLOWLIST_ONLY_DESCRIPTION =
  "Check each verified email against the allowlist before it can register, join the waitlist or pay. Existing registrations stay.";

function AllowlistSetupNotice({ allowlistOnly }: { allowlistOnly: boolean }) {
  const settingsLink = (
    <TextLink underline="always" render={<Link to="/dashboard/settings/allowlist" />}>
      Settings
    </TextLink>
  );

  return allowlistOnly ? (
    <Text variant="error" as="span">
      No one can register until the allowlist URL and secret are saved in {settingsLink}.
    </Text>
  ) : (
    <>Save the allowlist URL and secret in {settingsLink} first.</>
  );
}

function AllowlistSection({ event }: { event: EventDoc }) {
  const update = useMutation(api.events.edit.update);
  const { data: allowlist } = useQuery(convexQuery(api.allowlist.getSettings, {}));
  const ready = allowlist?.url !== null && allowlist?.hasSecret === true;

  return (
    <SettingsSection title="Allowlist">
      <SettingsGroup>
        <SettingsRow
          label="Allowlist only"
          htmlFor="allowlist-only"
          description={
            ready || allowlist === undefined ? (
              ALLOWLIST_ONLY_DESCRIPTION
            ) : (
              <AllowlistSetupNotice allowlistOnly={event.allowlistOnly} />
            )
          }
          control="compact"
        >
          <AutoSaveSwitch
            id="allowlist-only"
            checked={event.allowlistOnly}
            disabled={!ready && !event.allowlistOnly}
            errorLabel="Could not save the setting. Try again."
            onSave={(allowlistOnly) => update({ eventId: event._id, allowlistOnly })}
          />
        </SettingsRow>
      </SettingsGroup>
    </SettingsSection>
  );
}

/** Registration settings for allowing multiple Registrations per email, Capacity, Allowlist-only mode, and Participant Fields. */
export function EventRegistrationSettings({ event }: { event: EventDoc }) {
  return (
    <SettingsPage
      title="Registration"
      description="Who can register, how many, and what they're asked."
    >
      <RegistrationLimitsSection event={event} />
      <AllowlistSection event={event} />
      <ParticipantFieldsManager eventId={event._id} />
    </SettingsPage>
  );
}
