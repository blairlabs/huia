import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import type { CurrentPreview } from "@/components/ui/upload";
import { ImageSettingRow, ImageThumbnail } from "@/components/settings/image-setting-row";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAutoSave } from "@/components/settings/auto-save";
import {
  AutoSaveDate,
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
import { richTextFieldSchema } from "@/components/rich-text/rich-text-content";
import { EventLocationField } from "@/features/events/event-location-field";
import { DeleteEventDialog } from "@/features/events/delete-event-dialog";
import { EventPreviewLink } from "@/features/events/event-preview-link";
import { ParticipantFieldsManager } from "@/features/events/participant-fields-manager";
import { eventStatusLabel } from "@/features/events/event-status";
import { eventDateFromInput, eventDateToInput, NZD_INPUT_FORMAT } from "@/lib/format";
import { toast, toastError } from "@/lib/toast";
import { uploadFileWithWorkflow } from "@/lib/upload-workflow";
import type { EventDoc } from "@/lib/convex-queries";
import { nextEventStatuses, type EventStatus } from "@/shared/event-status";
import {
  EVENT_IMAGE_MAX_BYTES,
  MAX_EVENT_CAPACITY,
  WAITLIST_CONFIRMATION_TEXT_MAX_CHARS,
} from "@/shared/limits";

const MIN_TICKET_PRICE = 0.5;

function requireText(message: string) {
  return (value: string) => (value === "" ? message : undefined);
}

function EventImageUpload({
  eventId,
  currentPreview,
}: {
  eventId: Id<"events">;
  currentPreview?: CurrentPreview | null;
}) {
  const [removing, setRemoving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const generateUploadUrl = useMutation(api.events.generateImageUploadUrl);
  const registerImageStorage = useMutation(api.events.registerImageStorage);
  const setImage = useMutation(api.events.setImage);
  const cleanupImageUpload = useMutation(api.events.cleanupImageUpload);
  const removeImage = useMutation(api.events.removeImage);
  const hasImage = Boolean(currentPreview);

  async function handleFiles(files: File[]) {
    const file = files[0];

    if (!file) return;
    setUploading(true);

    try {
      await uploadFileWithWorkflow(file, {
        prepare: async () => {
          const upload = await generateUploadUrl({ eventId });

          return { uploadUrl: upload.uploadUrl, context: upload };
        },
        commit: async ({ storageId, context }) => {
          await registerImageStorage({ eventId, uploadId: context.uploadId, storageId });
          await setImage({ eventId, uploadId: context.uploadId, storageId });
        },
        cleanup: async ({ storageId, context }) => {
          await cleanupImageUpload({ eventId, uploadId: context.uploadId, storageId });
        },
      });
      toast.success("Event image updated");
    } catch (err) {
      toastError(err, "Could not upload event image");
    } finally {
      setUploading(false);
    }
  }

  async function handleRemove() {
    setRemoving(true);

    try {
      await removeImage({ eventId });
      toast.success("Event image removed");
    } catch (err) {
      toastError(err, "Could not remove event image");
    } finally {
      setRemoving(false);
    }
  }

  return (
    <ImageSettingRow
      label="Event image"
      description="Shown at the top of the public page and on the organisation page."
      preview={
        <ImageThumbnail
          src={currentPreview?.url}
          alt={currentPreview?.alt ?? "Event image"}
          aspect="wide"
        />
      }
      hasImage={hasImage}
      maxBytes={EVENT_IMAGE_MAX_BYTES}
      uploading={uploading}
      removing={removing}
      onUpload={handleFiles}
      onRemove={handleRemove}
      uploadAriaLabel="Upload event image"
    />
  );
}

export function EventGeneralSettings({
  event,
  isAdmin,
  onDeleted,
}: {
  event: EventDoc;
  isAdmin: boolean;
  onDeleted: () => void | Promise<void>;
}) {
  const update = useMutation(api.events.update);
  const eventId = event._id;
  const startDate = eventDateToInput(event.startDate);
  const endDate = eventDateToInput(event.endDate);

  return (
    <SettingsPage title="General" description="The Event's name, dates, place, and public page.">
      <SettingsSection title="Details">
        <SettingsGroup>
          <SettingsRow label="Name" htmlFor="event-name">
            <AutoSaveInput
              id="event-name"
              value={event.name}
              validate={requireText("Name is required")}
              errorLabel="Could not save the name"
              onSave={(name) => update({ eventId, name })}
            />
          </SettingsRow>
          <SettingsRow
            label="URL slug"
            htmlFor="event-slug"
            description={`The public page lives at /events/${event.slug}.`}
          >
            <AutoSaveInput
              id="event-slug"
              value={event.slug}
              validate={requireText("URL slug is required")}
              errorLabel="Could not save the URL slug"
              onSave={(slug) => update({ eventId, slug })}
            />
          </SettingsRow>
          <SettingsRow
            label="Contact email"
            htmlFor="event-contact-email"
            description="Shown on the public page so people can ask questions."
          >
            <AutoSaveInput
              id="event-contact-email"
              type="email"
              placeholder="hello@example.com"
              value={event.contactEmail ?? ""}
              errorLabel="Could not save the contact email"
              onSave={(contactEmail) => update({ eventId, contactEmail: contactEmail || null })}
            />
          </SettingsRow>
        </SettingsGroup>
      </SettingsSection>

      <SettingsSection title="Date and place">
        <SettingsGroup>
          <SettingsRow label="Start date" htmlFor="event-start" control="narrow">
            <AutoSaveDate
              id="event-start"
              value={startDate}
              errorLabel="Could not save the start date"
              validate={(value) => {
                const start = eventDateFromInput(value);
                const end = eventDateFromInput(endDate);

                return start !== undefined && end !== undefined && end < start
                  ? "Start date can't be after the end date"
                  : undefined;
              }}
              onSave={(value) => update({ eventId, startDate: eventDateFromInput(value) ?? null })}
            />
          </SettingsRow>
          <SettingsRow
            label="End date"
            htmlFor="event-end"
            description="Leave blank for a one-day Event."
            control="narrow"
          >
            <AutoSaveDate
              id="event-end"
              value={endDate}
              min={startDate || undefined}
              errorLabel="Could not save the end date"
              validate={(value) => {
                const start = eventDateFromInput(startDate);
                const end = eventDateFromInput(value);

                return start !== undefined && end !== undefined && end < start
                  ? "End date can't be before the start date"
                  : undefined;
              }}
              onSave={(value) => update({ eventId, endDate: eventDateFromInput(value) ?? null })}
            />
          </SettingsRow>
          <SettingsRow
            label="Location"
            htmlFor="event-location"
            description="Pick a search result to pin it on a map."
            control="block"
          >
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
          <SettingsRow
            label="Public content"
            description="Everything people read about the Event before they register."
            control="block"
          >
            <AutoSaveRichText
              value={event.description}
              errorLabel="Could not save the public content"
              onSave={(content) =>
                update({ eventId, description: richTextFieldSchema.parse(content) })
              }
            />
          </SettingsRow>
        </SettingsGroup>
      </SettingsSection>

      {isAdmin ? (
        <SettingsSection title="Danger zone">
          <SettingsGroup tone="destructive">
            <SettingsRow
              label="Delete event"
              description="Permanently deletes the Event and all of its registrations."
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

function EventStatusControl({ event, isAdmin }: { event: EventDoc; isAdmin: boolean }) {
  const setStatus = useMutation(api.events.setStatus);
  const [nextStatus, setNextStatus] = useState<EventStatus>(event.status);
  const [syncedStatus, setSyncedStatus] = useState(event.status);
  const [pending, setPending] = useState(false);
  const status = event.status;

  if (syncedStatus !== status) {
    setSyncedStatus(status);
    setNextStatus(status);
  }

  const transitions = nextEventStatuses(status);

  const options = [status, ...transitions].map((value) => ({
    value,
    label: eventStatusLabel(value),
  }));

  const canChange = isAdmin && nextStatus !== status && transitions.includes(nextStatus);

  async function saveStatus() {
    if (!canChange || pending) return;
    setPending(true);

    try {
      await setStatus({ eventId: event._id, status: nextStatus });
      toast.success("Event status updated");
    } catch (err) {
      toastError(err, "Could not update event status");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex w-full gap-2">
      <Select
        items={options}
        value={nextStatus}
        disabled={!isAdmin || pending}
        onValueChange={(value) => {
          const next = options.find((option) => option.value === value);

          if (next) setNextStatus(next.value);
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
      <Button size="sm" onClick={() => void saveStatus()} disabled={!canChange || pending}>
        {pending ? "Updating…" : "Update"}
      </Button>
    </div>
  );
}

export function EventLifecycleSettings({ event, isAdmin }: { event: EventDoc; isAdmin: boolean }) {
  const statusDescription =
    event.status === "waitlist"
      ? "Waitlist events can only move to accepting registrations."
      : "Draft events are private. Waitlist, accepting, and closed events are public.";

  return (
    <SettingsPage
      title="Lifecycle"
      description="Where the Event is in its life, from Draft to closed."
      autoSave={false}
    >
      <SettingsSection title="Status">
        <SettingsGroup>
          <SettingsRow label="Status" htmlFor="event-status" description={statusDescription}>
            <EventStatusControl event={event} isAdmin={isAdmin} />
          </SettingsRow>
          {isAdmin && event.status === "draft" ? (
            <SettingsRow
              label="Preview link"
              description="Share this link with anyone who needs to see the Draft before it goes live. Publishing the Event turns it off."
              control="block"
            >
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
  const update = useMutation(api.events.update);
  const save = useAutoSave();
  const isPaid = event.ticketPriceCents > 0;
  const [wantsPaid, setWantsPaid] = useState(isPaid);
  const showPrice = isPaid || wantsPaid;

  async function togglePaid(next: boolean) {
    setWantsPaid(next);

    if (!next && isPaid) {
      await save(() => update({ eventId: event._id, ticketPriceCents: 0 }), {
        errorLabel: "Could not make tickets free",
      });
    }
  }

  return (
    <SettingsSection title="Tickets">
      <SettingsGroup>
        <SettingsRow
          label="Paid event"
          htmlFor="paid-event"
          description={
            showPrice
              ? "Charge participants to register."
              : "Registration is free for participants."
          }
          control="compact"
        >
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
                ? "In NZD. Paid tickets must be at least $0.50."
                : "Enter a price to start charging. Paid tickets must be at least $0.50."
            }
          >
            <AutoSaveNumber
              id="ticket-price"
              value={isPaid ? event.ticketPriceCents / 100 : null}
              min={MIN_TICKET_PRICE}
              step={0.01}
              format={NZD_INPUT_FORMAT}
              placeholder="$25.00"
              errorLabel="Could not save the ticket price"
              validate={(value) => {
                if (value === null) return "Enter a ticket price, or turn paid tickets off.";

                return value < MIN_TICKET_PRICE
                  ? "Ticket price must be at least $0.50."
                  : undefined;
              }}
              onSave={(value) =>
                update({ eventId: event._id, ticketPriceCents: Math.round((value ?? 0) * 100) })
              }
            />
          </SettingsRow>
        ) : null}
      </SettingsGroup>
    </SettingsSection>
  );
}

export function EventPricingSettings({ event }: { event: EventDoc }) {
  return (
    <SettingsPage title="Pricing" description="What participants pay to register.">
      <TicketPricingSection event={event} />
    </SettingsPage>
  );
}

export function EventWaitlistSettings({ event }: { event: EventDoc }) {
  const update = useMutation(api.events.update);

  return (
    <SettingsPage title="Waitlist" description="What people see when they join the Waitlist.">
      <SettingsSection title="Confirmation">
        <SettingsGroup>
          <SettingsRow
            label="Confirmation text"
            htmlFor="waitlist-confirmation"
            description="Shown after someone joins the Waitlist. Leave blank for the default message."
            control="block"
          >
            <AutoSaveTextarea
              id="waitlist-confirmation"
              rows={4}
              value={event.waitlistConfirmationText ?? ""}
              errorLabel="Could not save the confirmation text"
              validate={(value) =>
                value.length > WAITLIST_CONFIRMATION_TEXT_MAX_CHARS
                  ? `Confirmation text must be ${WAITLIST_CONFIRMATION_TEXT_MAX_CHARS} characters or fewer`
                  : undefined
              }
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
  const update = useMutation(api.events.update);
  const save = useAutoSave();
  const hasLimit = event.capacity > 0;
  const [wantsLimit, setWantsLimit] = useState(hasLimit);
  const showCapacity = hasLimit || wantsLimit;

  async function toggleLimit(next: boolean) {
    setWantsLimit(next);

    if (!next && hasLimit) {
      await save(() => update({ eventId: event._id, capacity: 0 }), {
        errorLabel: "Could not remove the capacity limit",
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
            errorLabel="Could not save the setting"
            onSave={(allowMultipleRegistrationsPerEmail) =>
              update({ eventId: event._id, allowMultipleRegistrationsPerEmail })
            }
          />
        </SettingsRow>
        <SettingsRow
          label="Limit capacity"
          htmlFor="limit-capacity"
          description="A paid checkout in progress holds a spot until it's paid or expires (about 35 minutes)."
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
            description="The most people who can register. Lowering it doesn't cancel checkouts already in progress."
          >
            <AutoSaveNumber
              id="capacity"
              value={hasLimit ? event.capacity : null}
              min={1}
              max={MAX_EVENT_CAPACITY}
              step={1}
              errorLabel="Could not save the capacity"
              validate={(value) =>
                value === null ||
                !Number.isInteger(value) ||
                value < 1 ||
                value > MAX_EVENT_CAPACITY
                  ? `Enter a whole number from 1 to ${MAX_EVENT_CAPACITY}.`
                  : undefined
              }
              onSave={(capacity) => update({ eventId: event._id, capacity: capacity ?? 0 })}
            />
          </SettingsRow>
        ) : null}
      </SettingsGroup>
    </SettingsSection>
  );
}

export function EventRegistrationSettings({ event }: { event: EventDoc }) {
  return (
    <SettingsPage
      title="Registration"
      description="Who can register, how many, and what they're asked."
    >
      <RegistrationLimitsSection event={event} />
      <ParticipantFieldsManager eventId={event._id} />
    </SettingsPage>
  );
}
