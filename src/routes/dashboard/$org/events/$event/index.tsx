import { createFileRoute, notFound } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { StatCard } from "@/components/dashboard/stat-card";
import { EventOverviewSkeleton } from "@/components/dashboard/skeletons";
import { useEvent } from "@/lib/use-event";
import { useOrg } from "@/lib/use-org";
import { env } from "@/lib/env";

export const Route = createFileRoute("/dashboard/$org/events/$event/")({
  component: EventOverview,
});

function EventOverview() {
  const { org, isOwner } = useOrg();
  const { eventId, event } = useEvent();
  const stats = useQuery(api.analytics.forEvent, { eventId });
  const setPublished = useMutation(api.events.setPublished);
  const update = useMutation(api.events.update);
  const isLoading = event === undefined || org === undefined;
  const isNotFound = !event || !org;

  if (isLoading) return <EventOverviewSkeleton />;
  if (isNotFound) return notFound();

  const publicUrl = `${env.VITE_APP_URL}/${org.slug}/${event.slug}`;
  const isPublished = event.status === "published";
  const isStatsLoading = stats === undefined;

  async function togglePublished(next: boolean) {
    try {
      await setPublished({ eventId, published: next });
      toast.success(next ? "Event published" : "Event unpublished");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed");
    }
  }

  async function toggleRegistration(next: boolean) {
    try {
      await update({ eventId, registrationOpen: next });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed");
    }
  }

  return (
    <Stack gap={6}>
      <Row className="justify-between">
        <Stack gap={1}>
          <Text variant="title">{event.name}</Text>
          <Badge variant={isPublished ? "default" : "secondary"} className="w-fit">
            {event.status}
          </Badge>
        </Stack>
        {isPublished ? (
          <a
            href={publicUrl}
            target="_blank"
            rel="noreferrer"
            className="text-sm underline underline-offset-4"
          >
            View public page
          </a>
        ) : null}
      </Row>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Registrations" value={stats?.registrations} loading={isStatsLoading} />
        <StatCard label="Checked in" value={stats?.checkedIn} loading={isStatsLoading} />
        <StatCard
          label="Attendance"
          value={stats ? `${Math.round(stats.attendanceRate * 100)}%` : undefined}
          loading={isStatsLoading}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Publishing</CardTitle>
        </CardHeader>
        <CardContent>
          <Stack gap={4}>
            <Row className="justify-between">
              <Stack gap={0}>
                <Label>Published</Label>
                <Text variant="muted">Make this event visible at its public URL.</Text>
              </Stack>
              <Switch checked={isPublished} onCheckedChange={togglePublished} disabled={!isOwner} />
            </Row>
            <Row className="justify-between">
              <Stack gap={0}>
                <Label>Registration open</Label>
                <Text variant="muted">Allow new attendees to register.</Text>
              </Stack>
              <Switch checked={event.registrationOpen} onCheckedChange={toggleRegistration} />
            </Row>
          </Stack>
        </CardContent>
      </Card>
    </Stack>
  );
}
