import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import type { JSONContent } from "@tiptap/react";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { EventSettingsSkeleton } from "@/components/dashboard/skeletons";
import { DeleteEventDialog } from "@/components/dashboard/delete-event-dialog";
import { EventPublishingCard } from "@/components/dashboard/event-publishing-card";
import { RichTextEditor } from "@/components/rich-text-editor";
import { CustomFieldsManager } from "@/components/dashboard/custom-fields-manager";
import { eventDateFromInput, eventDateToInput, priceFromInput, priceToInput } from "@/lib/format";
import { useEvent } from "@/lib/use-event";
import { useOrg } from "@/lib/use-org";

const settingsTabs = ["general", "publishing", "pricing", "registration"] as const;
const searchSchema = z.object({
  tab: z.enum(settingsTabs).optional().catch(undefined),
});

export const Route = createFileRoute("/dashboard/$org/events/$event/settings")({
  validateSearch: searchSchema,
  component: EventSettings,
});

function errorMessage(err: unknown) {
  return err instanceof Error ? err.message : "Could not save";
}

function pricingError(isPaid: boolean, ticketPrice: string) {
  const trimmedPrice = ticketPrice.trim();
  const parsedPrice = Number(trimmedPrice);
  const hasInvalidPrice = [!trimmedPrice, !Number.isFinite(parsedPrice), parsedPrice <= 0].some(
    Boolean,
  );
  if (!isPaid) return null;
  if (hasInvalidPrice) {
    return "Enter a valid ticket price, or turn paid tickets off.";
  }
  if (parsedPrice < 0.5) return "Ticket price must be at least $0.50, or free.";
  return null;
}

type EventDoc = NonNullable<ReturnType<typeof useEvent>["event"]>;
type SettingsTab = (typeof settingsTabs)[number];
type EventFormState = {
  name: string;
  slug: string;
  location: string;
  contactEmail: string;
  startDate: string;
  endDate: string;
};

function shouldInitializeEventDraft(
  event: EventDoc | null | undefined,
  initializedEventId: string | null,
): event is EventDoc {
  return Boolean(event) && initializedEventId !== event?._id;
}

function eventDraft(event: EventDoc) {
  return {
    form: {
      name: event.name,
      slug: event.slug,
      location: event.location ?? "",
      contactEmail: event.contactEmail ?? "",
      startDate: eventDateToInput(event.startDate),
      endDate: eventDateToInput(event.endDate),
    },
    description: event.description as JSONContent | undefined,
    isPaid: event.ticketPriceCents > 0,
    ticketPrice: priceToInput(event.ticketPriceCents),
  };
}

function EventSettings() {
  const { org, isOwner } = useOrg();
  const { eventId, event } = useEvent();
  const { tab } = Route.useSearch();
  const update = useMutation(api.events.update);
  const navigate = Route.useNavigate();
  const initializedEventIdRef = useRef<string | null>(null);

  const [form, setForm] = useState<EventFormState>({
    name: "",
    slug: "",
    location: "",
    contactEmail: "",
    startDate: "",
    endDate: "",
  });
  const [description, setDescription] = useState<JSONContent | undefined>();
  const [isPaid, setIsPaid] = useState(false);
  const [ticketPrice, setTicketPrice] = useState("");
  const [generalPending, setGeneralPending] = useState(false);
  const [pricingPending, setPricingPending] = useState(false);
  const connectStatus = useQuery(api.connect.status, org ? { orgId: org._id } : "skip");

  useEffect(() => {
    if (!shouldInitializeEventDraft(event, initializedEventIdRef.current)) return;

    const nextDraft = eventDraft(event);
    initializedEventIdRef.current = event._id;
    setForm(nextDraft.form);
    setDescription(nextDraft.description);
    setIsPaid(nextDraft.isPaid);
    setTicketPrice(nextDraft.ticketPrice);
  }, [event]);

  const isLoading = event === undefined || org === undefined;
  const isNotFound = !event || !org;

  if (isLoading) return <EventSettingsSkeleton showDanger={org === undefined || isOwner} />;
  if (isNotFound) throw notFound();

  const currentOrg = org;

  async function saveGeneral() {
    setGeneralPending(true);
    try {
      await update({
        eventId,
        name: form.name.trim(),
        slug: form.slug.trim(),
        location: form.location.trim() || undefined,
        contactEmail: form.contactEmail.trim() || undefined,
        startDate: eventDateFromInput(form.startDate),
        endDate: eventDateFromInput(form.endDate),
        description,
      });
      toast.success("General settings saved");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setGeneralPending(false);
    }
  }

  async function savePricing() {
    // Validate the raw price before conversion: priceFromInput silently coerces
    // negative or non-numeric input to 0, which would save a free ticket.
    const validationError = pricingError(isPaid, ticketPrice);
    if (validationError) {
      toast.error(validationError);
      return;
    }
    setPricingPending(true);
    try {
      await update({
        eventId,
        ticketPriceCents: isPaid ? priceFromInput(ticketPrice) : 0,
      });
      toast.success("Pricing saved");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setPricingPending(false);
    }
  }

  const field = (key: keyof typeof form) => ({
    value: form[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      setForm((f) => ({ ...f, [key]: e.target.value })),
  });

  const ticketPriceCents = isPaid ? priceFromInput(ticketPrice) : 0;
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
    <Stack gap={6}>
      <Text variant="title">Settings</Text>

      <Tabs
        value={selectedTab}
        onValueChange={(value) => selectTab(value as SettingsTab)}
        className="gap-6"
      >
        <TabsList className="w-full justify-start overflow-x-auto">
          <TabsTrigger value="general">General</TabsTrigger>
          <TabsTrigger value="publishing">Publishing</TabsTrigger>
          <TabsTrigger value="pricing">Pricing</TabsTrigger>
          <TabsTrigger value="registration">Registration</TabsTrigger>
        </TabsList>

        <TabsContent value="general">
          <Stack gap={6}>
            <Card>
              <CardHeader>
                <CardTitle>Details</CardTitle>
              </CardHeader>
              <CardContent>
                <Stack gap={4}>
                  <Stack gap={2}>
                    <Label htmlFor="name">Name</Label>
                    <Input id="name" {...field("name")} />
                  </Stack>
                  <Stack gap={2}>
                    <Label htmlFor="slug">URL slug</Label>
                    <Input id="slug" {...field("slug")} />
                  </Stack>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Stack gap={2}>
                      <Label htmlFor="start">Start</Label>
                      <Input id="start" type="date" {...field("startDate")} />
                    </Stack>
                    <Stack gap={2}>
                      <Label htmlFor="end">End</Label>
                      <Input id="end" type="date" {...field("endDate")} />
                    </Stack>
                  </div>
                  <Stack gap={2}>
                    <Label htmlFor="location">Location</Label>
                    <Input id="location" {...field("location")} />
                  </Stack>
                  <Stack gap={2}>
                    <Label htmlFor="contact">Contact email</Label>
                    <Input id="contact" type="email" {...field("contactEmail")} />
                  </Stack>
                </Stack>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Public content</CardTitle>
              </CardHeader>
              <CardContent>
                <RichTextEditor value={description} onChange={setDescription} />
              </CardContent>
            </Card>

            <div>
              <Button onClick={saveGeneral} disabled={generalPending}>
                {generalPending ? "Saving…" : "Save changes"}
              </Button>
            </div>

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
        </TabsContent>

        <TabsContent value="publishing">
          <EventPublishingCard
            eventId={eventId}
            isOwner={isOwner}
            isPublished={event.status === "published"}
            registrationOpen={event.registrationOpen}
          />
        </TabsContent>

        <TabsContent value="pricing">
          <Stack gap={6}>
            <Card>
              <CardHeader>
                <CardTitle>Ticket pricing</CardTitle>
              </CardHeader>
              <CardContent>
                <Stack gap={4}>
                  <Row className="justify-between">
                    <Stack gap={0}>
                      <Label htmlFor="paid-event">Paid event</Label>
                      <Text variant="muted">Charge attendees for registration.</Text>
                    </Stack>
                    <Switch id="paid-event" checked={isPaid} onCheckedChange={setIsPaid} />
                  </Row>

                  {isPaid ? (
                    <Stack gap={2}>
                      <Label htmlFor="ticket-price">Price (NZD)</Label>
                      <Input
                        id="ticket-price"
                        type="number"
                        min={0.5}
                        step={0.01}
                        inputMode="decimal"
                        placeholder="25.00"
                        value={ticketPrice}
                        onChange={(e) => setTicketPrice(e.target.value)}
                      />
                      <Text variant="muted">Paid tickets must be at least $0.50.</Text>
                    </Stack>
                  ) : (
                    <Text variant="muted">Registration will be free for attendees.</Text>
                  )}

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
            </Card>

            <div>
              <Button onClick={savePricing} disabled={pricingPending}>
                {pricingPending ? "Saving…" : "Save changes"}
              </Button>
            </div>
          </Stack>
        </TabsContent>

        <TabsContent value="registration">
          <Card>
            <CardHeader>
              <CardTitle>Custom fields</CardTitle>
            </CardHeader>
            <CardContent>
              <CustomFieldsManager eventId={eventId} />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </Stack>
  );
}
