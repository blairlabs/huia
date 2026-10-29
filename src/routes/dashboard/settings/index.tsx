import { createFileRoute, notFound } from "@tanstack/react-router";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { OrgSettingsSkeleton } from "@/features/organisation/org-settings-skeleton";
import { OrgDetailsCard } from "@/features/organisation/org-details-card";
import { OrgBrandingCard } from "@/features/organisation/org-branding-card";
import { OrgLegalCard } from "@/features/organisation/org-legal-card";
import { OrgTimeZoneCard } from "@/features/organisation/org-time-zone-card";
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
          policy links.
        </Text>
      </Stack>
      <OrgDetailsCard key={`${org._id}-details`} org={org} isAdmin={isAdmin} />
      <OrgBrandingCard key={`${org._id}-branding`} org={org} isAdmin={isAdmin} />
      <OrgLegalCard key={`${org._id}-legal`} org={org} isAdmin={isAdmin} />
      <OrgTimeZoneCard key={`${org._id}-time-zone`} org={org} isAdmin={isAdmin} />
    </Stack>
  );
}
