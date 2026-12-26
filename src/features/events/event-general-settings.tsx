import { Result } from "effect";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { FieldHint } from "@/components/ui/field-hint";
import type { CurrentPreview } from "@/components/ui/upload";
import { ImageThumbnail } from "@/components/image-thumbnail";
import { AutoSaveImage, AutoSaveInput } from "@/components/settings/auto-save-controls";
import { AutoSaveDate } from "@/components/settings/auto-save-date";
import { AutoSaveRichText } from "@/components/settings/auto-save-rich-text";
import {
  SettingsGroup,
  SettingsPage,
  SettingsRow,
  SettingsSection,
} from "@/components/settings/settings-layout";
import { parseRichTextField } from "@/components/rich-text/rich-text-content";
import { EventLocationField } from "@/features/events/event-location-field";
import { DeleteEventDialog } from "@/features/events/delete-event-dialog";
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
import { EVENT_IMAGE_UPLOAD_FAILED } from "@/features/events/event-image-cleanup";
import { eventImageUploadFailure, uploadEventImage } from "@/features/events/event-image-upload";
import { runClientEffect } from "@/lib/run-client-effect";
import type { EventDoc } from "@/lib/convex-queries";
import { EVENT_IMAGE_MAX_BYTES } from "@/shared/limits";
import { eventContactEmailSchema, eventNameSchema, eventSlugSchema } from "@/shared/events";
import { schemaValidator } from "@/lib/schema-validator";

const PUBLIC_CONTENT_SAVE_FAILED = "Could not save the public content. Try again.";

const validateEventName = schemaValidator(eventNameSchema);
const validateEventSlug = schemaValidator(eventSlugSchema);
const validateContactEmail = schemaValidator(eventContactEmailSchema);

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

  async function uploadImage(file: File) {
    const uploaded = await runClientEffect(
      uploadEventImage(
        { generateUploadUrl, registerImageStorage, setImage, cleanupImageUpload },
        eventId,
        file,
      ),
    );

    if (Result.isFailure(uploaded)) return eventImageUploadFailure(uploaded.failure);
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
        onUpload={uploadImage}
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
