import { useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import type { JSONContent } from "@tiptap/react";
import { z, type RefinementCtx } from "zod";
import { api } from "@/convex/_generated/api";
import { useAppForm } from "@/components/forms/form";
import { UnsavedChangesGuard } from "@/components/forms/unsaved-changes-guard";
import { resetIfUnedited, useSyncedForm } from "@/hooks/use-synced-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { RichTextEditor } from "@/components/rich-text-editor";
import {
  eventDateFromInput,
  eventDateToInput,
  isValidEventDateInput,
  parseTicketPriceCents,
  priceToInput,
} from "@/lib/format";
import { toastError } from "@/lib/toast";
import { uploadImage } from "@/lib/upload-image";
import type { Id } from "@/convex/_generated/dataModel";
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

const generalSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  slug: z.string().trim().min(1, "URL slug is required"),
  location: z.string(),
  contactEmail: z.string(),
  startDate: eventDateInputSchema,
  endDate: eventDateInputSchema,
  description: z.custom<JSONContent | undefined>(),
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

function generalDraft(event: EventDoc) {
  return {
    name: event.name,
    slug: event.slug,
    location: event.location ?? "",
    contactEmail: event.contactEmail ?? "",
    startDate: eventDateToInput(event.startDate),
    endDate: eventDateToInput(event.endDate),
    description: event.description as JSONContent | undefined,
  };
}

function pricingDraft(event: EventDoc) {
  return {
    isPaid: event.ticketPriceCents > 0,
    ticketPrice: priceToInput(event.ticketPriceCents),
  };
}

function EventImageUpload({
  eventId,
  currentUrl,
}: {
  eventId: Id<"events">;
  currentUrl?: string | null;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const generateUploadUrl = useMutation(api.events.generateImageUploadUrl);
  const registerImageStorage = useMutation(api.events.registerImageStorage);
  const setImage = useMutation(api.events.setImage);
  const cleanupImageUpload = useMutation(api.events.cleanupImageUpload);
  const removeImage = useMutation(api.events.removeImage);
  const hasImage = Boolean(currentUrl);

  async function handleFile(file: File) {
    if (file.size > EVENT_IMAGE_MAX_BYTES) {
      toast.error("Event image must be 4 MiB or smaller.");
      if (inputRef.current) inputRef.current.value = "";
      return;
    }
    setUploading(true);
    try {
      const upload = await generateUploadUrl({ eventId });
      await uploadImage(
        file,
        () => Promise.resolve(upload.uploadUrl),
        async (storageId) => {
          await registerImageStorage({ eventId, uploadId: upload.uploadId, storageId });
          await setImage({ eventId, uploadId: upload.uploadId, storageId });
        },
        (storageId) => cleanupImageUpload({ eventId, uploadId: upload.uploadId, storageId }),
      );
      toast.success("Event image updated");
    } catch (err) {
      toastError(err, "Could not upload event image");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function handleRemove() {
    setUploading(true);
    try {
      await removeImage({ eventId });
      toast.success("Event image removed");
    } catch (err) {
      toastError(err, "Could not remove event image");
    } finally {
      setUploading(false);
    }
  }

  return (
    <Stack gap={2}>
      <Label>Event image</Label>
      <div className="overflow-hidden rounded-xl border bg-muted/30">
        <div className="relative aspect-[16/9] w-full">
          {uploading ? (
            <span className="absolute inset-0 flex items-center justify-center bg-muted">
              <Spinner />
            </span>
          ) : currentUrl ? (
            <img src={currentUrl} alt="Event" className="size-full object-cover" />
          ) : (
            <span className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
              No event image
            </span>
          )}
        </div>
      </div>
      <Row gap={2} className="items-center">
        <Button
          variant="outline"
          size="sm"
          disabled={uploading}
          onClick={() => inputRef.current?.click()}
          type="button"
        >
          {hasImage ? "Change image" : "Upload image"}
        </Button>
        {hasImage ? (
          <Button
            variant="ghost"
            size="sm"
            disabled={uploading}
            onClick={handleRemove}
            type="button"
          >
            Remove
          </Button>
        ) : null}
        <Text variant="muted">WebP, PNG, or JPEG. Max 4 MiB.</Text>
      </Row>
      <input
        ref={inputRef}
        type="file"
        aria-label="Upload event image"
        accept="image/webp,image/png,image/jpeg"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleFile(file);
        }}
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
      contactEmail: parsed.contactEmail.trim(),
      startDate: parsed.startDate,
      endDate: parsed.endDate,
      description: parsed.description,
    };
    await update({
      eventId: event._id,
      name: saved.name,
      slug: saved.slug,
      location: saved.location || undefined,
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
                {(field) => <field.TextField id="location" label="Location" />}
              </form.AppField>
              <form.AppField name="contactEmail">
                {(field) => <field.TextField id="contact" label="Contact email" type="email" />}
              </form.AppField>

              <EventImageUpload eventId={event._id} currentUrl={event.imageUrl} />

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

export function EventPricingSettingsCard({
  event,
  orgSlug,
  paymentsReady,
  connectStatusLoaded,
}: {
  event: EventDoc;
  orgSlug: string;
  paymentsReady: boolean;
  connectStatusLoaded: boolean;
}) {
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
                    description="Charge attendees for registration."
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
                    <Text variant="muted">Registration will be free for attendees.</Text>
                  )
                }
              </form.Subscribe>

              <form.Subscribe
                selector={(state) => ({
                  isPaid: state.values.isPaid,
                  ticketPrice: state.values.ticketPrice,
                })}
              >
                {({ isPaid, ticketPrice }) => {
                  const ticketPriceCents = isPaid ? (parseTicketPriceCents(ticketPrice) ?? 0) : 0;
                  const showPaymentWarning =
                    ticketPriceCents > 0 && connectStatusLoaded && !paymentsReady;

                  return showPaymentWarning ? (
                    <Text variant="muted" className="text-amber-800">
                      This event has a ticket price, but payments are not enabled yet.{" "}
                      <Link
                        to="/dashboard/$org/settings"
                        params={{ org: orgSlug }}
                        className="underline underline-offset-4"
                      >
                        Connect Stripe in organisation settings
                      </Link>{" "}
                      before opening registration, or paid checkout will be blocked.
                    </Text>
                  ) : null;
                }}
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
