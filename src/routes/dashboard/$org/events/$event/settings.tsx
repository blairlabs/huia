import { useEffect, useState } from "react";
import { createFileRoute, Link, notFound, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import type { JSONContent } from "@tiptap/react";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { EventSettingsSkeleton } from "@/components/dashboard/skeletons";
import { DeleteEventDialog } from "@/components/dashboard/delete-event-dialog";
import { EventPublishingCard } from "@/components/dashboard/event-publishing-card";
import { RichTextEditor } from "@/components/rich-text-editor";
import { CustomFieldsManager } from "@/components/dashboard/custom-fields-manager";
import { eventDateFromInput, eventDateToInput, priceFromInput, priceToInput } from "@/lib/format";
import { useEvent } from "@/lib/use-event";
import { useOrg } from "@/lib/use-org";

export const Route = createFileRoute("/dashboard/$org/events/$event/settings")({
  component: EventSettings,
});

function EventSettings() {
  const { org, isOwner } = useOrg();
  const { eventId, event } = useEvent();
  const update = useMutation(api.events.update);
  const navigate = useNavigate();

  const [form, setForm] = useState({
    name: "",
    slug: "",
    location: "",
    contactEmail: "",
    startDate: "",
    endDate: "",
  });
  const [description, setDescription] = useState<JSONContent | undefined>();
  const [ticketPrice, setTicketPrice] = useState("");
  const [pending, setPending] = useState(false);
  const connectStatus = useQuery(api.connect.status, org ? { orgId: org._id } : "skip");

  useEffect(() => {
    if (event) {
      setForm({
        name: event.name,
        slug: event.slug,
        location: event.location ?? "",
        contactEmail: event.contactEmail ?? "",
        startDate: eventDateToInput(event.startDate),
        endDate: eventDateToInput(event.endDate),
      });
      setDescription(event.description as JSONContent | undefined);
      setTicketPrice(priceToInput(event.ticketPriceCents));
    }
  }, [event]);

  const isLoading = event === undefined || org === undefined;
  const isNotFound = !event || !org;

  if (isLoading) return <EventSettingsSkeleton showDanger={org === undefined || isOwner} />;
  if (isNotFound) throw notFound();

  const currentOrg = org;

  async function save() {
    // Validate the raw price before conversion: priceFromInput silently coerces
    // negative or non-numeric input to 0, which would save a free ticket.
    const trimmedPrice = ticketPrice.trim();
    const parsedPrice = trimmedPrice === "" ? 0 : Number(trimmedPrice);
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      toast.error("Enter a valid ticket price, or 0 for free.");
      return;
    }
    setPending(true);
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
        ticketPriceCents: priceFromInput(ticketPrice),
      });
      toast.success("Event saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save");
    } finally {
      setPending(false);
    }
  }

  const field = (key: keyof typeof form) => ({
    value: form[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      setForm((f) => ({ ...f, [key]: e.target.value })),
  });

  const ticketPriceCents = priceFromInput(ticketPrice);
  const paymentsReady = connectStatus?.paymentsEnabled === true;
  const showPaymentWarning = ticketPriceCents > 0 && connectStatus !== undefined && !paymentsReady;

  return (
    <Stack gap={6}>
      <Text variant="title">Settings</Text>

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

      <EventPublishingCard
        eventId={eventId}
        isOwner={isOwner}
        isPublished={event.status === "published"}
        registrationOpen={event.registrationOpen}
      />

      <Card>
        <CardHeader>
          <CardTitle>Ticket pricing</CardTitle>
        </CardHeader>
        <CardContent>
          <Stack gap={3}>
            <Stack gap={2}>
              <Label htmlFor="ticket-price">Price (NZD)</Label>
              <Input
                id="ticket-price"
                type="number"
                min={0}
                step={0.01}
                inputMode="decimal"
                placeholder="0.00"
                value={ticketPrice}
                onChange={(e) => setTicketPrice(e.target.value)}
              />
              <Text variant="muted">Leave at 0 for free registration.</Text>
            </Stack>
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

      <Card>
        <CardHeader>
          <CardTitle>Custom fields</CardTitle>
        </CardHeader>
        <CardContent>
          <CustomFieldsManager eventId={eventId} />
        </CardContent>
      </Card>

      <div>
        <Button onClick={save} disabled={pending}>
          {pending ? "Saving…" : "Save changes"}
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
  );
}
