import { useReducer, useState } from "react";
import { Result } from "effect";
import { useMutation } from "convex/react";
import { convexQuery } from "@convex-dev/react-query";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { TextLink } from "@/components/text-link";
import { Text } from "@/components/text";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { FieldHint } from "@/components/ui/field-hint";
import { Switch } from "@/components/ui/switch";
import type { CurrentPreview } from "@/components/ui/upload";
import { ImageThumbnail } from "@/components/image-thumbnail";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAutoSave } from "@/components/settings/auto-save-state";
import {
  AutoSaveDate,
  AutoSaveImage,
  AutoSaveInput,
  AutoSaveNumber,
  AutoSaveRichText,
  AutoSaveSwitch,
  AutoSaveTextarea,
} from "@/components/settings/auto-save-controls";
import {
  SettingsGroup,
  SettingsPage,
  SettingsRow,
  SettingsSection,
} from "@/components/settings/settings-layout";
import { parseRichTextField } from "@/components/rich-text/rich-text-content";
import { EventLocationField } from "@/features/events/event-location-field";
import { DeleteEventDialog } from "@/features/events/delete-event-dialog";
import { EventPreviewLink } from "@/features/events/event-preview-link";
import { ParticipantFieldsManager } from "@/features/events/participant-fields-manager";
import {
  eventStatusEditorCanSave,
  eventStatusEditorOptions,
  eventStatusEditorReducer,
  eventStatusLabel,
  initialEventStatusEditorState,
} from "@/features/events/event-status";
import {
  eventDateFromInput,
  eventDateToInput,
  eventSchedule,
  eventScheduleError,
  eventTimeFromInput,
  eventTimeToInput,
  nextEventSchedule,
} from "@/shared/event-schedule";
import type { EventScheduleField } from "@/shared/event-schedule";
import { centsToPrice, NZD_INPUT_FORMAT, priceToCents } from "@/shared/money";
import { toast, toastError } from "@/lib/toast";
import { reportUnexpectedError } from "@/lib/error-tracking";
import { getUserErrorMessage } from "@/lib/errors";
import {
  EVENT_IMAGE_CLEANUP_FAILED,
  EVENT_IMAGE_UPLOAD_FAILED,
  eventImageCleanupNotice,
} from "@/features/events/event-image-cleanup";
import { CONNECTION_FAILED_MESSAGE } from "@/lib/connection";
import { isUploadUnreachable, postToUploadUrl } from "@/lib/upload-storage";
import { imageResizeFailureMessage, resizeEventImage } from "@/lib/resize-image";
import { runClientEffect } from "@/lib/run-client-effect";
import type { EventDoc } from "@/lib/convex-queries";
import { deriveEventLifecycle } from "@/shared/event-status";
import { EVENT_IMAGE_MAX_BYTES, MAX_EVENT_CAPACITY, MIN_CHARGE_CENTS } from "@/shared/limits";
import {
  capacityLimitSchema,
  DEFAULT_WAITLIST_CONFIRMATION_TEXT,
  eventContactEmailSchema,
  eventNameSchema,
  eventSlugSchema,
  PAID_TICKET_PRICE_MESSAGE,
  paidTicketPriceCentsSchema,
  waitlistConfirmationTextSchema,
} from "@/shared/events";
import { schemaValidator } from "@/lib/schema-validator";
import { shouldNeverHappen } from "@/shared/defects";

const PUBLIC_CONTENT_SAVE_FAILED = "Could not save the public content. Try again.";

const MIN_TICKET_PRICE = centsToPrice(MIN_CHARGE_CENTS);

const validateEventName = schemaValidator(eventNameSchema);
const validateEventSlug = schemaValidator(eventSlugSchema);
const validateContactEmail = schemaValidator(eventContactEmailSchema);
const validateWaitlistConfirmationText = schemaValidator(waitlistConfirmationTextSchema);
const validatePaidTicketPrice = schemaValidator(paidTicketPriceCentsSchema);
const validateCapacityLimit = schemaValidator(capacityLimitSchema);

function EventImageUpload({
  eventId,
  currentPreview,
}: {
  eventId: Id<"events">;
  currentPreview?: CurrentPreview | null;
}) {
  const generateUploadUrl = useMutation(api.events.images.generateImageUploadUrl);
  const registerImageStorage = useMutation(api.events.images.registerImageStorage);
  const setImage = useMutation(api.events.images.setImage);
  const cleanupImageUpload = useMutation(api.events.images.cleanupImageUpload);
  const removeImage = useMutation(api.events.images.removeImage);
  const hasImage = Boolean(currentPreview);

  async function uploadEventImage(file: File) {
    const encodedResult = await runClientEffect(resizeEventImage(file));

    if (Result.isFailure(encodedResult)) {
      const { failure } = encodedResult;

      if (failure.reason === "Canvas") throw failure;

      if (failure.reason === "ReadFailed")
        return { ok: false, message: EVENT_IMAGE_UPLOAD_FAILED, cause: failure } as const;

      return {
        ok: false,
        message: imageResizeFailureMessage(failure.operation, failure.reason),
      } as const;
    }

    const encoded = encodedResult.success;

    const widths =
      encoded.kind === "responsive" ? encoded.variants.map(({ width }) => width) : null;

    const files =
      encoded.kind === "responsive" ? encoded.variants.map(({ blob }) => blob) : [encoded.file];

    const { uploadId, uploadUrls } = await generateUploadUrl({ eventId, widths });

    async function cleanUpFailedUpload(uploadMessage: string) {
      try {
        await cleanupImageUpload({ eventId, uploadId });
      } catch (cause) {
        console.error("Event image upload cleanup failed", {
          eventId,
          uploadId,
          cleanupError: cause,
        });
        reportUnexpectedError(cause);

        const notice = eventImageCleanupNotice(
          uploadMessage,
          getUserErrorMessage(cause, EVENT_IMAGE_CLEANUP_FAILED),
        );

        if (notice) toast.error(notice);
      }
    }

    try {
      for (const [index, blob] of files.entries()) {
        const uploadUrl = uploadUrls[index];

        if (!uploadUrl) shouldNeverHappen("Missing Event image upload URL");

        const stored = await runClientEffect(postToUploadUrl(blob, uploadUrl));

        if (Result.isFailure(stored)) {
          if (isUploadUnreachable(stored.failure)) {
            void cleanUpFailedUpload(CONNECTION_FAILED_MESSAGE);

            return { ok: false, message: CONNECTION_FAILED_MESSAGE } as const;
          }

          await cleanUpFailedUpload(EVENT_IMAGE_UPLOAD_FAILED);

          return { ok: false, message: EVENT_IMAGE_UPLOAD_FAILED, cause: stored.failure } as const;
        }

        await registerImageStorage({ eventId, uploadId, storageId: stored.success });
      }

      await setImage({ eventId, uploadId });
    } catch (cause) {
      await cleanUpFailedUpload(getUserErrorMessage(cause, EVENT_IMAGE_UPLOAD_FAILED));

      throw cause;
    }
  }

  return (
    <SettingsRow
      label="Event image"
      control="image"
      leading={
        <ImageThumbnail
          src={currentPreview?.url}
          alt={currentPreview?.alt ?? "Event image"}
          aspect="wide"
        />
      }
    >
      <AutoSaveImage
        hasImage={hasImage}
        maxBytes={EVENT_IMAGE_MAX_BYTES}
        onUpload={uploadEventImage}
        onRemove={() => removeImage({ eventId })}
        uploadErrorLabel={EVENT_IMAGE_UPLOAD_FAILED}
        removeErrorLabel="Could not remove event image. Try again."
        uploadAriaLabel="Upload event image"
      />
    </SettingsRow>
  );
}

/** General Event settings for name, URL slug, contact email, schedule, Location, public content, and image, saving edits automatically; deletion is shown only to Admins. */
export function EventGeneralSettings({
  event,
  isAdmin,
  onDeleted,
}: {
  event: EventDoc;
  isAdmin: boolean;
  onDeleted: () => void | Promise<void>;
}) {
  const update = useMutation(api.events.edit.update);
  const eventId = event._id;
  const startDate = eventDateToInput(event.startDate);
  const endDate = eventDateToInput(event.endDate);
  const schedule = eventSchedule(event);

  const scheduleError = (field: EventScheduleField, value: number | undefined) =>
    eventScheduleError(nextEventSchedule(schedule, { [field]: value ?? null }), field)?.message;

  return (
    <SettingsPage title="General" description="The event's name, dates, place, and public page.">
      <SettingsSection title="Details">
        <SettingsGroup>
          <SettingsRow label="Name" htmlFor="event-name">
            <AutoSaveInput
              id="event-name"
              value={event.name}
              validate={validateEventName}
              errorLabel="Could not save the name. Try again."
              onSave={(name) => update({ eventId, name })}
            />
          </SettingsRow>
          <SettingsRow label="URL slug" htmlFor="event-slug">
            <AutoSaveInput
              id="event-slug"
              prefix="/events/"
              value={event.slug}
              validate={validateEventSlug}
              errorLabel="Could not save the URL slug. Try again."
              onSave={(slug) => update({ eventId, slug })}
            />
          </SettingsRow>
          <SettingsRow label="Contact email" htmlFor="event-contact-email">
            <AutoSaveInput
              id="event-contact-email"
              type="email"
              placeholder="hello@example.com"
              value={event.contactEmail ?? ""}
              validate={validateContactEmail}
              errorLabel="Could not save the contact email. Try again."
              onSave={(contactEmail) => update({ eventId, contactEmail: contactEmail || null })}
            />
          </SettingsRow>
        </SettingsGroup>
      </SettingsSection>

      <SettingsSection title="Date and place">
        <SettingsGroup>
          <SettingsRow label="Starts" htmlFor="event-start" control="pair">
            <AutoSaveDate
              id="event-start"
              value={startDate}
              errorLabel="Could not save the start date. Try again."
              validate={(value) => scheduleError("startDate", eventDateFromInput(value))}
              onSave={(value) => update({ eventId, startDate: eventDateFromInput(value) ?? null })}
            />
            <AutoSaveInput
              id="event-start-time"
              type="time"
              aria-label="Start time"
              value={eventTimeToInput(event.startTime)}
              disabled={event.startDate === undefined}
              errorLabel="Could not save the start time. Try again."
              validate={(value) => scheduleError("startTime", eventTimeFromInput(value))}
              onSave={(value) => update({ eventId, startTime: eventTimeFromInput(value) ?? null })}
            />
          </SettingsRow>
          <SettingsRow label="Ends" htmlFor="event-end" control="pair">
            <AutoSaveDate
              id="event-end"
              value={endDate}
              min={startDate || undefined}
              errorLabel="Could not save the end date. Try again."
              validate={(value) => scheduleError("endDate", eventDateFromInput(value))}
              onSave={(value) => update({ eventId, endDate: eventDateFromInput(value) ?? null })}
            />
            <AutoSaveInput
              id="event-end-time"
              type="time"
              aria-label="End time"
              value={eventTimeToInput(event.endTime)}
              disabled={event.startTime === undefined}
              errorLabel="Could not save the end time. Try again."
              validate={(value) => scheduleError("endTime", eventTimeFromInput(value))}
              onSave={(value) => update({ eventId, endTime: eventTimeFromInput(value) ?? null })}
            />
          </SettingsRow>
          <SettingsRow label="Location" htmlFor="event-location" control="block">
            <EventLocationField
              id="event-location"
              value={{
                location: event.location ?? "",
                latitude: event.latitude ?? null,
                longitude: event.longitude ?? null,
              }}
              onSave={(next) =>
                update({
                  eventId,
                  location: next.location || null,
                  latitude: next.location ? next.latitude : null,
                  longitude: next.location ? next.longitude : null,
                })
              }
            />
          </SettingsRow>
        </SettingsGroup>
      </SettingsSection>

      <SettingsSection title="Public page">
        <SettingsGroup>
          <EventImageUpload eventId={eventId} currentPreview={event.imagePreview} />
          <SettingsRow label="Public content" labelId="event-public-content-label" control="block">
            <AutoSaveRichText
              value={event.description}
              aria-labelledby="event-public-content-label"
              errorLabel={PUBLIC_CONTENT_SAVE_FAILED}
              onSave={async (content) => {
                const parsed = parseRichTextField(content);

                if (Result.isFailure(parsed)) {
                  return {
                    ok: false,
                    message:
                      "Could not save the public content in its current format. Try it as plain text.",
                  };
                }

                return await update({ eventId, description: parsed.success });
              }}
            />
          </SettingsRow>
        </SettingsGroup>
      </SettingsSection>

      {isAdmin ? (
        <SettingsSection title="Danger zone">
          <SettingsGroup tone="destructive">
            <SettingsRow
              label="Delete event"
              hint={
                <FieldHint tone="warning" label="Warning about deleting the event">
                  Permanently deletes the event and all of its registrations.
                </FieldHint>
              }
              control="compact"
            >
              <DeleteEventDialog eventId={eventId} onDeleted={onDeleted}>
                <Button variant="destructive-outline">Delete event</Button>
              </DeleteEventDialog>
            </SettingsRow>
          </SettingsGroup>
        </SettingsSection>
      ) : null}
    </SettingsPage>
  );
}

function EventStatusControl({
  event,
  canManageEvent,
}: {
  event: EventDoc;
  canManageEvent: boolean;
}) {
  const setStatus = useMutation(api.events.lifecycle.setStatus);

  const [state, dispatch] = useReducer(
    eventStatusEditorReducer,
    event.status,
    initialEventStatusEditorState,
  );

  const options = eventStatusEditorOptions(state).map((value) => ({
    value,
    label: eventStatusLabel(value),
  }));

  const canSave = canManageEvent && eventStatusEditorCanSave(state);

  async function saveStatus() {
    if (!canSave) return;

    dispatch({ type: "save-started" });

    try {
      await setStatus({ eventId: event._id, from: event.status, status: state.selectedStatus });
      toast.success("Event status updated");
    } catch (cause) {
      toastError(cause, "Could not update event status. Try again.");
    } finally {
      dispatch({ type: "save-finished" });
    }
  }

  return (
    <div className="flex w-full gap-2">
      <Select
        items={options}
        value={state.selectedStatus}
        disabled={!canManageEvent || state.saving}
        onValueChange={(value) => {
          const next = options.find((option) => option.value === value);

          if (next) dispatch({ type: "option-picked", status: next.value });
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
        {state.saving ? "Updating…" : "Update"}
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

function TicketPricingSection({ event }: { event: EventDoc }) {
  const update = useMutation(api.events.edit.update);
  const save = useAutoSave();
  const isPaid = event.ticketPriceCents > 0;
  const [wantsPaid, setWantsPaid] = useState(isPaid);
  const showPrice = isPaid || wantsPaid;

  async function togglePaid(next: boolean) {
    setWantsPaid(next);

    if (!next && isPaid) {
      await save(() => update({ eventId: event._id, ticketPriceCents: 0 }), {
        errorLabel: "Could not make tickets free. Try again.",
      });
    }
  }

  return (
    <SettingsSection title="Tickets">
      <SettingsGroup>
        <SettingsRow label="Paid event" htmlFor="paid-event" control="compact">
          <Switch
            id="paid-event"
            checked={showPrice}
            onCheckedChange={(next) => void togglePaid(next)}
          />
        </SettingsRow>
        {showPrice ? (
          <SettingsRow
            label="Ticket price"
            htmlFor="ticket-price"
            control="narrow"
            description={
              isPaid
                ? `In NZD. ${PAID_TICKET_PRICE_MESSAGE}.`
                : `Enter a price to start charging. ${PAID_TICKET_PRICE_MESSAGE}.`
            }
          >
            <AutoSaveNumber
              id="ticket-price"
              value={isPaid ? centsToPrice(event.ticketPriceCents) : null}
              min={MIN_TICKET_PRICE}
              step={0.01}
              format={NZD_INPUT_FORMAT}
              placeholder="$25.00"
              errorLabel="Could not save the ticket price. Try again."
              validate={(value) =>
                value === null
                  ? "Enter a ticket price, or turn paid tickets off."
                  : validatePaidTicketPrice(priceToCents(value))
              }
              onSave={(value) =>
                update({ eventId: event._id, ticketPriceCents: priceToCents(value ?? 0) })
              }
            />
          </SettingsRow>
        ) : null}
      </SettingsGroup>
    </SettingsSection>
  );
}

/** Pricing settings for toggling a paid Event and setting its NZD ticket price; turning paid off saves a zero price. */
export function EventPricingSettings({ event }: { event: EventDoc }) {
  return (
    <SettingsPage title="Pricing" description="What participants pay to register.">
      <TicketPricingSection event={event} />
    </SettingsPage>
  );
}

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
