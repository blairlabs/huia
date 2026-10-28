import { createFileRoute, notFound } from "@tanstack/react-router";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { OrgSettingsSkeleton } from "@/components/dashboard/skeletons";
import { OrgBrandingCard } from "@/components/dashboard/org-branding-card";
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
        <Text variant="muted">How the organisation appears on its public pages.</Text>
      </Stack>
      <OrgBrandingCard key={org._id} org={org} isAdmin={isAdmin} />
    </Stack>
  );
}
