import { useEffect, useRef } from "react";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import type { JSONContent } from "@tiptap/react";
import { z, type RefinementCtx } from "zod";
import { api } from "@/convex/_generated/api";
import { useAppForm } from "@/components/forms/form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { SettingsTabs } from "@/components/dashboard/settings-tabs";
import { EventSettingsSkeleton } from "@/components/dashboard/skeletons";
import { DeleteEventDialog } from "@/components/dashboard/delete-event-dialog";
import { EventPublishingCard } from "@/components/dashboard/event-publishing-card";
import { RichTextEditor } from "@/components/rich-text-editor";
import { CustomFieldsManager } from "@/components/dashboard/custom-fields-manager";
import { eventDateFromInput, eventDateToInput, priceFromInput, priceToInput } from "@/lib/format";
import { toastError } from "@/lib/toast";
import { useEvent } from "@/lib/use-event";
import { useOrg } from "@/lib/use-org";

const settingsTabs = ["general", "publishing", "pricing", "registration"] as const;
const searchSchema = z.object({
  tab: z.enum(settingsTabs).optional().catch(undefined),
});

const generalSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  slug: z.string().trim().min(1, "URL slug is required"),
  location: z.string(),
  contactEmail: z.string(),
  startDate: z.string(),
  endDate: z.string(),
  description: z.custom<JSONContent | undefined>(),
});

function parseTicketPrice(input: string): number | null {
  const trimmedPrice = input.trim();
  const parsedPrice = Number(trimmedPrice);
  if (!trimmedPrice || !Number.isFinite(parsedPrice) || parsedPrice <= 0) return null;
  return parsedPrice;
}

function validateTicketPricing(
  value: { isPaid: boolean; ticketPrice: string },
  ctx: RefinementCtx,
) {
  if (!value.isPaid) return;

  const parsedPrice = parseTicketPrice(value.ticketPrice);
  if (parsedPrice === null) {
    ctx.addIssue({
      code: "custom",
      message: "Enter a valid ticket price, or turn paid tickets off.",
      path: ["ticketPrice"],
    });
    return;
  }

  if (parsedPrice < 0.5) {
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

export const Route = createFileRoute("/dashboard/$org/events/$event/settings")({
  validateSearch: searchSchema,
  component: EventSettings,
});

type EventDoc = NonNullable<ReturnType<typeof useEvent>["event"]>;
type SettingsTab = (typeof settingsTabs)[number];

function shouldInitializeEventDraft(
  event: EventDoc | null | undefined,
  initializedEventId: string | null,
): event is EventDoc {
  return Boolean(event) && initializedEventId !== event?._id;
}

function eventDraft(event: EventDoc) {
  return {
    general: {
      name: event.name,
      slug: event.slug,
      location: event.location ?? "",
      contactEmail: event.contactEmail ?? "",
      startDate: eventDateToInput(event.startDate),
      endDate: eventDateToInput(event.endDate),
      description: event.description as JSONContent | undefined,
    },
    pricing: {
      isPaid: event.ticketPriceCents > 0,
      ticketPrice: priceToInput(event.ticketPriceCents),
    },
  };
}

function EventSettings() {
  const { org, isOwner } = useOrg();
  const { eventId, event } = useEvent();
  const { tab } = Route.useSearch();
  const update = useMutation(api.events.update);
  const navigate = Route.useNavigate();
  const initializedEventIdRef = useRef<string | null>(null);
  const connectStatus = useQuery(api.connect.status, org ? { orgId: org._id } : "skip");

  const generalForm = useAppForm({
    defaultValues: {
      name: "",
      slug: "",
      location: "",
      contactEmail: "",
      startDate: "",
      endDate: "",
      description: undefined as JSONContent | undefined,
    },
    validators: { onSubmit: generalSchema },
    onSubmit: async ({ value }) => {
      const parsed = generalSchema.parse(value);
      try {
        await update({
          eventId,
          name: parsed.name,
          slug: parsed.slug,
          location: parsed.location.trim() || undefined,
          contactEmail: parsed.contactEmail.trim() || undefined,
          startDate: eventDateFromInput(parsed.startDate),
          endDate: eventDateFromInput(parsed.endDate),
          description: parsed.description,
        });
        toast.success("General settings saved");
      } catch (err) {
        toastError(err, "Could not save event settings");
      }
    },
  });

  const pricingForm = useAppForm({
    defaultValues: {
      isPaid: false,
      ticketPrice: "",
    },
    validators: { onSubmit: pricingSchema },
    onSubmit: async ({ value }) => {
      const parsed = pricingSchema.parse(value);
      try {
        await update({
          eventId,
          ticketPriceCents: parsed.isPaid ? priceFromInput(parsed.ticketPrice) : 0,
        });
        toast.success("Pricing saved");
      } catch (err) {
        toastError(err, "Could not save pricing");
      }
    },
  });

  useEffect(() => {
    if (!shouldInitializeEventDraft(event, initializedEventIdRef.current)) return;

    const nextDraft = eventDraft(event);
    initializedEventIdRef.current = event._id;
    generalForm.reset(nextDraft.general);
    pricingForm.reset(nextDraft.pricing);
  }, [event, generalForm, pricingForm]);

  const isLoading = event === undefined || org === undefined;
  const isNotFound = !event || !org;

  if (isLoading) return <EventSettingsSkeleton showDanger={org === undefined || isOwner} />;
  if (isNotFound) throw notFound();

  const currentOrg = org;
  const ticketPriceCents = pricingForm.state.values.isPaid
    ? priceFromInput(pricingForm.state.values.ticketPrice)
    : 0;
  const paymentsReady = connectStatus?.paymentsEnabled === true;
  const showPaymentWarning = ticketPriceCents > 0 && connectStatus !== undefined && !paymentsReady;
  const selectedTab = tab ?? "general";

  function selectTab(nextTab: SettingsTab) {
    navigate({
      search: (current) => ({ ...current, tab: nextTab === "general" ? undefined : nextTab }),
      replace: true,
    });
  }

  return (
    <SettingsTabs
      selectedTab={selectedTab}
      onTabChange={selectTab}
      tabs={[
        {
          value: "general",
          label: "General",
          content: (
            <Stack gap={6}>
              <Card>
                <CardHeader>
                  <CardTitle>Details</CardTitle>
                </CardHeader>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void generalForm.handleSubmit();
                  }}
                >
                  <generalForm.AppForm>
                    <CardContent>
                      <Stack gap={4}>
                        <generalForm.AppField name="name">
                          {(field) => <field.TextField id="name" label="Name" required />}
                        </generalForm.AppField>
                        <generalForm.AppField name="slug">
                          {(field) => <field.TextField id="slug" label="URL slug" required />}
                        </generalForm.AppField>
                        <div className="grid gap-4 sm:grid-cols-2">
                          <generalForm.AppField name="startDate">
                            {(field) => (
                              <field.TextField id="start" label="Start" type="date" required />
                            )}
                          </generalForm.AppField>
                          <generalForm.AppField name="endDate">
                            {(field) => (
                              <field.TextField id="end" label="End" type="date" required />
                            )}
                          </generalForm.AppField>
                        </div>
                        <generalForm.AppField name="location">
                          {(field) => <field.TextField id="location" label="Location" />}
                        </generalForm.AppField>
                        <generalForm.AppField name="contactEmail">
                          {(field) => (
                            <field.TextField id="contact" label="Contact email" type="email" />
                          )}
                        </generalForm.AppField>

                        <generalForm.AppField name="description">
                          {(field) => (
                            <Stack gap={2}>
                              <CardTitle>Public content</CardTitle>
                              <RichTextEditor
                                value={field.state.value}
                                onChange={field.handleChange}
                              />
                            </Stack>
                          )}
                        </generalForm.AppField>
                      </Stack>
                    </CardContent>
                    <CardFooter>
                      <generalForm.SubmitButton pendingLabel="Saving…">
                        Save changes
                      </generalForm.SubmitButton>
                    </CardFooter>
                  </generalForm.AppForm>
                </form>
              </Card>

              {isOwner ? (
                <Card className="border-destructive/40">
                  <CardHeader>
                    <CardTitle className="text-destructive">Danger zone</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <DeleteEventDialog
                      eventId={eventId}
                      onDeleted={() =>
                        navigate({ to: "/dashboard/$org/events", params: { org: currentOrg.slug } })
                      }
                    >
                      <Button variant="destructive">Delete event</Button>
                    </DeleteEventDialog>
                  </CardContent>
                </Card>
              ) : null}
            </Stack>
          ),
        },
        {
          value: "publishing",
          label: "Publishing",
          content: (
            <EventPublishingCard
              eventId={eventId}
              isOwner={isOwner}
              isPublished={event.status === "published"}
              registrationOpen={event.registrationOpen}
            />
          ),
        },
        {
          value: "pricing",
          label: "Pricing",
          content: (
            <Stack gap={6}>
              <Card>
                <CardHeader>
                  <CardTitle>Ticket pricing</CardTitle>
                </CardHeader>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void pricingForm.handleSubmit();
                  }}
                >
                  <pricingForm.AppForm>
                    <CardContent>
                      <Stack gap={4}>
                        <pricingForm.AppField name="isPaid">
                          {(field) => (
                            <field.SwitchField
                              id="paid-event"
                              label="Paid event"
                              description="Charge attendees for registration."
                              inline
                            />
                          )}
                        </pricingForm.AppField>

                        <pricingForm.Subscribe selector={(state) => state.values.isPaid}>
                          {(isPaid) =>
                            isPaid ? (
                              <pricingForm.AppField name="ticketPrice">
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
                                    <Text variant="muted">
                                      Paid tickets must be at least $0.50.
                                    </Text>
                                  </Stack>
                                )}
                              </pricingForm.AppField>
                            ) : (
                              <Text variant="muted">Registration will be free for attendees.</Text>
                            )
                          }
                        </pricingForm.Subscribe>

                        {showPaymentWarning ? (
                          <Text variant="muted" className="text-amber-800">
                            This event has a ticket price, but payments are not enabled yet.{" "}
                            <Link
                              to="/dashboard/$org/settings"
                              params={{ org: currentOrg.slug }}
                              className="underline underline-offset-4"
                            >
                              Connect Stripe in organisation settings
                            </Link>{" "}
                            before opening registration, or paid checkout will be blocked.
                          </Text>
                        ) : null}
                      </Stack>
                    </CardContent>
                    <CardFooter>
                      <pricingForm.SubmitButton pendingLabel="Saving…">
                        Save changes
                      </pricingForm.SubmitButton>
                    </CardFooter>
                  </pricingForm.AppForm>
                </form>
              </Card>
            </Stack>
          ),
        },
        {
          value: "registration",
          label: "Registration",
          content: (
            <Card>
              <CardHeader>
                <CardTitle>Custom fields</CardTitle>
              </CardHeader>
              <CardContent>
                <CustomFieldsManager eventId={eventId} />
              </CardContent>
            </Card>
          ),
        },
      ]}
    />
  );
}
