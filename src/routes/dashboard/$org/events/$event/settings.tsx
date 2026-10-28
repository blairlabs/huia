import { createFileRoute, notFound } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Stack } from "@/components/layout";
import { SettingsTabs } from "@/components/dashboard/settings-tabs";
import { EventSettingsSkeleton } from "@/components/dashboard/skeletons";
import { DeleteEventDialog } from "@/components/dashboard/delete-event-dialog";
import { EventPublishingCard } from "@/components/dashboard/event-publishing-card";
import {
  EventDetailsSettingsCard,
  EventPricingSettingsCard,
  EventRegistrationSettingsCard,
  EventWaitlistSettingsCard,
} from "@/components/dashboard/event-settings-cards";
import { ParticipantFieldsManager } from "@/components/dashboard/participant-fields-manager";
import { useEvent } from "@/lib/use-event";
import { useOrg } from "@/lib/use-org";

const settingsTabs = ["general", "publishing", "pricing", "waitlist", "registration"] as const;
const searchSchema = z.object({
  tab: z.enum(settingsTabs).optional().catch(undefined),
});

export const Route = createFileRoute("/dashboard/$org/events/$event/settings")({
  validateSearch: searchSchema,
  component: EventSettings,
});

type SettingsTab = (typeof settingsTabs)[number];

function EventSettings() {
  const { org, isOwner } = useOrg();
  const { eventId, event } = useEvent();
  const { tab } = Route.useSearch();
  const navigate = Route.useNavigate();
  const connectStatus = useQuery(api.connect.status, org ? { orgId: org._id } : "skip");

  const isLoading = event === undefined || org === undefined;
  const isNotFound = !event || !org;

  if (isLoading) return <EventSettingsSkeleton showDanger={org === undefined || isOwner} />;
  if (isNotFound) throw notFound();

  const currentOrg = org;
  const paymentsReady = connectStatus?.paymentsEnabled === true;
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
              <EventDetailsSettingsCard key={event._id} event={event} />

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
          label: "Lifecycle",
          content: (
            <EventPublishingCard
              key={event._id}
              eventId={eventId}
              isOwner={isOwner}
              status={event.status}
            />
          ),
        },
        {
          value: "pricing",
          label: "Pricing",
          content: (
            <Stack gap={6}>
              <EventPricingSettingsCard
                key={event._id}
                event={event}
                orgSlug={currentOrg.slug}
                paymentsReady={paymentsReady}
                connectStatusLoaded={connectStatus !== undefined}
              />
            </Stack>
          ),
        },
        {
          value: "waitlist",
          label: "Waitlist",
          content: <EventWaitlistSettingsCard key={event._id} event={event} />,
        },
        {
          value: "registration",
          label: "Registration",
          content: (
            <Stack gap={6}>
              <EventRegistrationSettingsCard key={event._id} event={event} />
              <ParticipantFieldsManager eventId={eventId} />
            </Stack>
          ),
        },
      ]}
    />
  );
}
