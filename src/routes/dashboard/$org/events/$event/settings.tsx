import { useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import type { JSONContent } from "@tiptap/react";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CenteredMessage, PageTitle, Stack } from "@/components/primitives";
import { EventSettingsSkeleton } from "@/components/dashboard/skeletons";
import { RichTextEditor } from "@/components/rich-text-editor";
import { CustomFieldsManager } from "@/components/dashboard/custom-fields-manager";
import { useEvent } from "@/lib/use-event";
import { useOrg } from "@/lib/use-org";

export const Route = createFileRoute("/dashboard/$org/events/$event/settings")({
  component: EventSettings,
});

function toInput(ts?: number) {
  if (!ts) return "";
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromInput(value: string): number | undefined {
  if (!value) return undefined;
  const ts = new Date(value).getTime();
  return Number.isNaN(ts) ? undefined : ts;
}

function EventSettings() {
  const { org, isOwner } = useOrg();
  const { eventId, event } = useEvent();
  const update = useMutation(api.events.update);
  const remove = useMutation(api.events.remove);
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
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (event) {
      setForm({
        name: event.name,
        slug: event.slug,
        location: event.location ?? "",
        contactEmail: event.contactEmail ?? "",
        startDate: toInput(event.startDate),
        endDate: toInput(event.endDate),
      });
      setDescription(event.description as JSONContent | undefined);
    }
  }, [event]);

  const isLoading = event === undefined || org === undefined;
  const isNotFound = !event || !org;

  if (isLoading) return <EventSettingsSkeleton showDanger={org === undefined || isOwner} />;
  if (isNotFound) return <CenteredMessage>Event not found.</CenteredMessage>;

  const currentOrg = org;

  async function save() {
    setPending(true);
    try {
      await update({
        eventId,
        name: form.name.trim(),
        slug: form.slug.trim(),
        location: form.location.trim() || undefined,
        contactEmail: form.contactEmail.trim() || undefined,
        startDate: fromInput(form.startDate),
        endDate: fromInput(form.endDate),
        description,
      });
      toast.success("Event saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save");
    } finally {
      setPending(false);
    }
  }

  async function del() {
    if (!confirm("Delete this event and all its registrations?")) return;
    try {
      await remove({ eventId });
      await navigate({ to: "/dashboard/$org/events", params: { org: currentOrg.slug } });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete");
    }
  }

  const field = (key: keyof typeof form) => ({
    value: form[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      setForm((f) => ({ ...f, [key]: e.target.value })),
  });

  return (
    <Stack gap={6}>
      <PageTitle>Settings</PageTitle>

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
                <Input id="start" type="datetime-local" {...field("startDate")} />
              </Stack>
              <Stack gap={2}>
                <Label htmlFor="end">End</Label>
                <Input id="end" type="datetime-local" {...field("endDate")} />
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
            <Button variant="destructive" onClick={del}>
              Delete event
            </Button>
          </CardContent>
        </Card>
      ) : null}
    </Stack>
  );
}
