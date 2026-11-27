import { createFileRoute, notFound } from "@tanstack/react-router";
import { SettingsPageSkeleton } from "@/components/settings/settings-skeleton";
import { OrgBrandingSettings } from "@/features/organisation/org-settings-pages";
import { useOrg } from "@/lib/use-org";

export const Route = createFileRoute("/dashboard/settings/branding")({
  component: OrgBranding,
});

function OrgBranding() {
  const { org, isAdmin } = useOrg();

  if (org === undefined)
    return <SettingsPageSkeleton sections={[["captioned", "captioned"], ["swatch"]]} />;

  if (org === null) throw notFound();

  return <OrgBrandingSettings key={org._id} org={org} isAdmin={isAdmin} />;
}
