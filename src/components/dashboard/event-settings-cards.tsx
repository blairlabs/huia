import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { z, type RefinementCtx } from "zod";
import { api } from "@/convex/_generated/api";
import { useAppForm } from "@/components/forms/form";
import { EventLocationField } from "@/components/dashboard/event-location-field";
import { UnsavedChangesGuard } from "@/components/forms/unsaved-changes-guard";
import { resetIfUnedited, useSyncedForm } from "@/hooks/use-synced-form";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { UploadDropzone, type CurrentPreview } from "@/components/ui/upload";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { RichTextEditor } from "@/components/rich-text-editor";
import { richTextFieldSchema } from "@/lib/rich-text-content";
import {
  eventDateFromInput,
  eventDateToInput,
  isValidEventDateInput,
  parseTicketPriceCents,
  priceToInput,
} from "@/lib/format";
import { toastError } from "@/lib/toast";
import { uploadFileWithWorkflow } from "@/lib/upload-workflow";
import type { Id } from "@/convex/_generated/dataModel";
import { MAX_EVENT_CAPACITY, WAITLIST_CONFIRMATION_TEXT_MAX_CHARS } from "@/convex/lib/limits";
import type { useEvent } from "@/lib/use-event";

type EventDoc = NonNullable<ReturnType<typeof useEvent>["event"]>;

// Mirrors the server-side `EVENT_IMAGE_MAX_BYTES` limit in convex/events.ts so
// oversized files are rejected before an upload URL is requested.
const EVENT_IMAGE_MAX_BYTES = 4 * 1024 * 1024;

const eventDateInputSchema = z
  .string()
  .trim()
  .min(1, "Date is required")
  .refine(isValidEventDateInput, "Enter a valid date");

const generalSchema = z
  .object({
    name: z.string().trim().min(1, "Name is required"),
    slug: z.string().trim().min(1, "URL slug is required"),
    location: z.string(),
    latitude: z.number().min(-90).max(90).nullable(),
    longitude: z.number().min(-180).max(180).nullable(),
    contactEmail: z.string(),
    startDate: eventDateInputSchema,
    endDate: eventDateInputSchema,
    description: richTextFieldSchema,
  })
  .superRefine((value, ctx) => {
    // The server rejects coordinates without a label; surface it beside the field.
    if (value.latitude !== null && value.longitude !== null && value.location.trim() === "") {
      ctx.addIssue({
        code: "custom",
        path: ["location"],
        message: "Add a location name for the map pin",
      });
    }
  });

function validateTicketPricing(
  value: { isPaid: boolean; ticketPrice: string },
  ctx: RefinementCtx,
) {
  if (!value.isPaid) return;

  const ticketPriceCents = parseTicketPriceCents(value.ticketPrice);

  if (ticketPriceCents === null) {
    ctx.addIssue({
      code: "custom",
      message: "Enter a valid ticket price, or turn paid tickets off.",
      path: ["ticketPrice"],
    });

    return;
  }

  if (ticketPriceCents < 50) {
    ctx.addIssue({
      code: "custom",
      message: "Ticket price must be at least $0.50, or free.",
      path: ["ticketPrice"],
    });
  }
}

const pricingSchema = z
  .object({
    isPaid: z.boolean(),
    ticketPrice: z.string(),
  })
  .superRefine(validateTicketPricing);

const waitlistSchema = z.object({
  confirmationText: z
    .string()
    .max(
      WAITLIST_CONFIRMATION_TEXT_MAX_CHARS,
      `Confirmation text must be ${WAITLIST_CONFIRMATION_TEXT_MAX_CHARS} characters or fewer`,
    ),
});

const registrationSchema = z
  .object({
    allowMultipleRegistrationsPerEmail: z.boolean(),
    limitCapacity: z.boolean(),
    capacity: z.string(),
  })
  .superRefine((value, ctx) => {
    if (!value.limitCapacity) return;

    const capacity = Number(value.capacity);

    if (!Number.isInteger(capacity) || capacity < 1 || capacity > MAX_EVENT_CAPACITY) {
      ctx.addIssue({
        code: "custom",
        message: `Enter a whole number from 1 to ${MAX_EVENT_CAPACITY}.`,
        path: ["capacity"],
      });
    }
  });

function generalDraft(event: EventDoc): z.input<typeof generalSchema> {
  return {
    name: event.name,
    slug: event.slug,
    location: event.location ?? "",
    latitude: event.latitude ?? null,
    longitude: event.longitude ?? null,
    contactEmail: event.contactEmail ?? "",
    startDate: eventDateToInput(event.startDate),
    endDate: eventDateToInput(event.endDate),
    description: event.description,
  };
}

function pricingDraft(event: EventDoc) {
  return {
    isPaid: event.ticketPriceCents > 0,
    ticketPrice: priceToInput(event.ticketPriceCents),
  };
}

function waitlistDraft(event: EventDoc) {
  return {
    confirmationText: event.waitlistConfirmationText ?? "",
  };
}

function registrationDraft(event: EventDoc) {
  return {
    allowMultipleRegistrationsPerEmail: event.allowMultipleRegistrationsPerEmail,
    limitCapacity: event.capacity > 0,
    capacity: event.capacity > 0 ? String(event.capacity) : "",
  };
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
  const busy = removing || uploading;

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
    <Stack gap={2}>
      <Label>Event image</Label>
      <UploadDropzone
        accept="image/webp,image/png,image/jpeg"
        maxBytes={EVENT_IMAGE_MAX_BYTES}
        onUpload={handleFiles}
        currentPreview={currentPreview}
        chooseLabel={hasImage ? "Change image" : "Choose files"}
        onRemove={hasImage ? handleRemove : undefined}
        disabled={busy}
      />
    </Stack>
  );
}

export function EventDetailsSettingsCard({ event }: { event: EventDoc }) {
  const update = useMutation(api.events.update);

  async function save(value: ReturnType<typeof generalDraft>) {
    const parsed = generalSchema.parse(value);

    const saved = {
      name: parsed.name,
      slug: parsed.slug,
      location: parsed.location.trim(),
      latitude: parsed.latitude,
      longitude: parsed.longitude,
      contactEmail: parsed.contactEmail.trim(),
      startDate: parsed.startDate,
      endDate: parsed.endDate,
      description: parsed.description,
    };

    await update({
      eventId: event._id,
      name: saved.name,
      slug: saved.slug,
      location: saved.location || null,
      latitude: saved.latitude,
      longitude: saved.longitude,
      contactEmail: saved.contactEmail || undefined,
      startDate: eventDateFromInput(parsed.startDate),
      endDate: eventDateFromInput(parsed.endDate),
      description: saved.description,
    });

    return saved;
  }

  const form = useAppForm({
    defaultValues: generalDraft(event),
    validators: { onSubmit: generalSchema },
    onSubmit: async ({ value }) => {
      try {
        const saved = await save(value);
        // Clear the dirty state so the normalised server values (slugified URL,
        // trimmed text) can sync back into the inputs once the query updates.
        resetIfUnedited(form, value, saved);
        toast.success("General settings saved");
      } catch (err) {
        toastError(err, "Could not save event settings");
      }
    },
  });

  useSyncedForm(form, event.updatedAt, event._id, () => generalDraft(event));

  return (
    <Card>
      <CardHeader>
        <CardTitle>Details</CardTitle>
      </CardHeader>
      <form
        className="contents"
        onSubmit={(e) => {
          e.preventDefault();
          void form.handleSubmit();
        }}
      >
        <form.AppForm>
          <CardContent>
            <Stack gap={4}>
              <form.AppField name="name">
                {(field) => <field.TextField id="name" label="Name" required />}
              </form.AppField>
              <form.AppField name="slug">
                {(field) => <field.TextField id="slug" label="URL slug" required />}
              </form.AppField>
              <div className="grid gap-4 sm:grid-cols-2">
                <form.AppField name="startDate">
                  {(field) => <field.TextField id="start" label="Start" type="date" required />}
                </form.AppField>
                <form.AppField name="endDate">
                  {(field) => <field.TextField id="end" label="End" type="date" required />}
                </form.AppField>
              </div>
              <form.AppField name="location">
                {() => <EventLocationField id="location" />}
              </form.AppField>
              <form.AppField name="contactEmail">
                {(field) => <field.TextField id="contact" label="Contact email" type="email" />}
              </form.AppField>

              <EventImageUpload eventId={event._id} currentPreview={event.imagePreview} />

              <form.AppField name="description">
                {(field) => (
                  <Stack gap={2}>
                    <CardTitle>Public content</CardTitle>
                    <RichTextEditor value={field.state.value} onChange={field.handleChange} />
                  </Stack>
                )}
              </form.AppField>
            </Stack>
          </CardContent>
          <CardFooter>
            <form.SubmitButton pendingLabel="Saving…" requireDirty>
              Save changes
            </form.SubmitButton>
          </CardFooter>
          <form.Subscribe selector={(state) => !state.isDefaultValue}>
            {(hasChanges) => (
              <UnsavedChangesGuard when={hasChanges} onDiscard={() => form.reset()} />
            )}
          </form.Subscribe>
        </form.AppForm>
      </form>
    </Card>
  );
}

export function EventWaitlistSettingsCard({ event }: { event: EventDoc }) {
  const update = useMutation(api.events.update);

  async function save(value: ReturnType<typeof waitlistDraft>) {
    const parsed = waitlistSchema.parse(value);
    const confirmationText = parsed.confirmationText.trim();
    await update({
      eventId: event._id,
      waitlistConfirmationText: confirmationText || null,
    });

    return { confirmationText };
  }

  const form = useAppForm({
    defaultValues: waitlistDraft(event),
    validators: { onSubmit: waitlistSchema },
    onSubmit: async ({ value }) => {
      try {
        const saved = await save(value);
        resetIfUnedited(form, value, saved);
        toast.success("Waitlist settings saved");
      } catch (err) {
        toastError(err, "Could not save waitlist settings");
      }
    },
  });

  useSyncedForm(form, event.updatedAt, event._id, () => waitlistDraft(event));

  return (
    <Card>
      <CardHeader>
        <CardTitle>Waitlist</CardTitle>
      </CardHeader>
      <form
        className="contents"
        onSubmit={(e) => {
          e.preventDefault();
          void form.handleSubmit();
        }}
      >
        <form.AppForm>
          <CardContent>
            <Stack gap={4}>
              <form.AppField name="confirmationText">
                {(field) => (
                  <field.TextareaField
                    id="waitlist-confirmation"
                    label="Confirmation text"
                    description="Shown after someone joins the waitlist. Leave blank for the default message."
                    rows={4}
                  />
                )}
              </form.AppField>
            </Stack>
          </CardContent>
          <CardFooter>
            <form.SubmitButton pendingLabel="Saving…" requireDirty>
              Save changes
            </form.SubmitButton>
          </CardFooter>
          <form.Subscribe selector={(state) => !state.isDefaultValue}>
            {(hasChanges) => (
              <UnsavedChangesGuard when={hasChanges} onDiscard={() => form.reset()} />
            )}
          </form.Subscribe>
        </form.AppForm>
      </form>
    </Card>
  );
}

export function EventRegistrationSettingsCard({ event }: { event: EventDoc }) {
  const update = useMutation(api.events.update);

  async function save(value: z.input<typeof registrationSchema>) {
    const parsed = registrationSchema.parse(value);
    const capacity = parsed.limitCapacity ? Number(parsed.capacity) : 0;
    await update({
      eventId: event._id,
      allowMultipleRegistrationsPerEmail: parsed.allowMultipleRegistrationsPerEmail,
      capacity,
    });

    return {
      ...parsed,
      capacity: capacity > 0 ? String(capacity) : "",
    };
  }

  const form = useAppForm({
    defaultValues: registrationDraft(event),
    validators: { onSubmit: registrationSchema },
    onSubmit: async ({ value }) => {
      try {
        const saved = await save(value);
        resetIfUnedited(form, value, saved);
        toast.success("Registration settings saved");
      } catch (err) {
        toastError(err, "Could not save registration settings");
      }
    },
  });

  useSyncedForm(form, event.updatedAt, event._id, () => registrationDraft(event));

  return (
    <Card>
      <CardHeader>
        <CardTitle>Registration</CardTitle>
      </CardHeader>
      <form
        className="contents"
        onSubmit={(e) => {
          e.preventDefault();
          void form.handleSubmit();
        }}
      >
        <form.AppForm>
          <CardContent>
            <Stack gap={4}>
              <form.AppField name="allowMultipleRegistrationsPerEmail">
                {(field) => (
                  <field.SwitchField
                    id="allow-multiple-registrations-per-email"
                    label="Allow multiple registrations per email"
                    description="Let several registrations share one email, such as a parent registering two children. When off, each email can register once."
                    inline
                  />
                )}
              </form.AppField>

              <form.AppField name="limitCapacity">
                {(field) => (
                  <field.SwitchField
                    id="limit-capacity"
                    label="Limit capacity"
                    description="The most people who can register. A paid checkout in progress holds a spot until it's paid or expires (about 35 minutes). Lowering the limit doesn't cancel checkouts already in progress."
                    inline
                  />
                )}
              </form.AppField>

              <form.Subscribe selector={(state) => state.values.limitCapacity}>
                {(limitCapacity) =>
                  limitCapacity ? (
                    <form.AppField name="capacity">
                      {(field) => (
                        <field.TextField
                          id="capacity"
                          label="Capacity"
                          type="number"
                          min={1}
                          max={MAX_EVENT_CAPACITY}
                          step={1}
                          inputMode="numeric"
                          required
                        />
                      )}
                    </form.AppField>
                  ) : null
                }
              </form.Subscribe>
            </Stack>
          </CardContent>
          <CardFooter>
            <form.SubmitButton pendingLabel="Saving…" requireDirty>
              Save changes
            </form.SubmitButton>
          </CardFooter>
          <form.Subscribe selector={(state) => !state.isDefaultValue}>
            {(hasChanges) => (
              <UnsavedChangesGuard when={hasChanges} onDiscard={() => form.reset()} />
            )}
          </form.Subscribe>
        </form.AppForm>
      </form>
    </Card>
  );
}

export function EventPricingSettingsCard({ event }: { event: EventDoc }) {
  const update = useMutation(api.events.update);

  async function save(value: ReturnType<typeof pricingDraft>) {
    const parsed = pricingSchema.parse(value);
    const ticketPriceCents = parsed.isPaid ? (parseTicketPriceCents(parsed.ticketPrice) ?? 0) : 0;
    await update({ eventId: event._id, ticketPriceCents });

    return ticketPriceCents;
  }

  const form = useAppForm({
    defaultValues: pricingDraft(event),
    validators: { onSubmit: pricingSchema },
    onSubmit: async ({ value }) => {
      try {
        const ticketPriceCents = await save(value);
        // Reset to the canonical, normalised values so the input reflects what
        // was saved (e.g. "20" becomes "20.00") instead of the raw entry.
        resetIfUnedited(form, value, {
          isPaid: ticketPriceCents > 0,
          ticketPrice: priceToInput(ticketPriceCents),
        });
        toast.success("Pricing saved");
      } catch (err) {
        toastError(err, "Could not save pricing");
      }
    },
  });

  useSyncedForm(form, event.updatedAt, event._id, () => pricingDraft(event));

  return (
    <Card>
      <CardHeader>
        <CardTitle>Ticket pricing</CardTitle>
      </CardHeader>
      <form
        className="contents"
        onSubmit={(e) => {
          e.preventDefault();
          void form.handleSubmit();
        }}
      >
        <form.AppForm>
          <CardContent>
            <Stack gap={4}>
              <form.AppField name="isPaid">
                {(field) => (
                  <field.SwitchField
                    id="paid-event"
                    label="Paid event"
                    description="Charge participants to register."
                    inline
                  />
                )}
              </form.AppField>

              <form.Subscribe selector={(state) => state.values.isPaid}>
                {(isPaid) =>
                  isPaid ? (
                    <form.AppField name="ticketPrice">
                      {(field) => (
                        <Stack gap={2}>
                          <field.TextField
                            id="ticket-price"
                            label="Price (NZD)"
                            type="number"
                            min={0.5}
                            step={0.01}
                            inputMode="decimal"
                            placeholder="25.00"
                            required
                          />
                          <Text variant="muted">Paid tickets must be at least $0.50.</Text>
                        </Stack>
                      )}
                    </form.AppField>
                  ) : (
                    <Text variant="muted">Registration will be free for participants.</Text>
                  )
                }
              </form.Subscribe>
            </Stack>
          </CardContent>
          <CardFooter>
            <form.SubmitButton pendingLabel="Saving…" requireDirty>
              Save changes
            </form.SubmitButton>
          </CardFooter>
          <form.Subscribe selector={(state) => !state.isDefaultValue}>
            {(hasChanges) => (
              <UnsavedChangesGuard when={hasChanges} onDiscard={() => form.reset()} />
            )}
          </form.Subscribe>
        </form.AppForm>
      </form>
    </Card>
  );
}
