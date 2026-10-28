import { createFileRoute, notFound } from "@tanstack/react-router";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { OrgSettingsSkeleton } from "@/components/dashboard/skeletons";
import { OrgDetailsCard } from "@/components/dashboard/org-details-card";
import { OrgBrandingCard } from "@/components/dashboard/org-branding-card";
import { OrgLegalCard } from "@/components/dashboard/org-legal-card";
import { OrgTimeZoneCard } from "@/components/dashboard/org-time-zone-card";
import { OrgDiscordWebhookCard } from "@/components/dashboard/org-discord-webhook-card";
import { useOrg } from "@/lib/use-org";

export const Route = createFileRoute("/dashboard/settings/")({
  component: OrgSettings,
});

function OrgSettings() {
  const { org, isAdmin } = useOrg();

  if (org === undefined) return <OrgSettingsSkeleton />;

  if (org === null) throw notFound();

  return (
    <Stack gap={6}>
      <Stack gap={1}>
        <Text variant="title">Settings</Text>
        <Text variant="muted">
          How the organisation appears on its public pages, how it reads dates and times, and its
          Discord webhook.
        </Text>
      </Stack>
      <OrgDetailsCard key={`${org._id}-details`} org={org} isAdmin={isAdmin} />
      <OrgBrandingCard key={`${org._id}-branding`} org={org} isAdmin={isAdmin} />
      <OrgLegalCard key={`${org._id}-legal`} org={org} isAdmin={isAdmin} />
      <OrgTimeZoneCard key={`${org._id}-time-zone`} org={org} isAdmin={isAdmin} />
      <OrgDiscordWebhookCard key={`${org._id}-discord-webhook`} org={org} isAdmin={isAdmin} />
    </Stack>
  );
}
