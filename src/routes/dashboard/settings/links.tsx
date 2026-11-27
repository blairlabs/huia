import { createFileRoute, notFound } from "@tanstack/react-router";
import { SettingsPageSkeleton } from "@/components/settings/settings-skeleton";
import { OrgLinkSettings } from "@/features/organisation/org-settings-pages";
import { useOrg } from "@/lib/use-org";

export const Route = createFileRoute("/dashboard/settings/links")({
  component: OrgLinks,
});

function OrgLinks() {
  const { org, isAdmin } = useOrg();

  if (org === undefined)
    return <SettingsPageSkeleton sections={[["captioned"], ["field", "field", "field"]]} />;

  if (org === null) throw notFound();

  return <OrgLinkSettings key={org._id} org={org} isAdmin={isAdmin} />;
}
