import { createFileRoute, notFound } from "@tanstack/react-router";
import { SettingsPageSkeleton } from "@/components/settings/settings-skeleton";
import { OrgGeneralSettings } from "@/features/organisation/org-settings-pages";
import { useOrg } from "@/lib/use-org";

export const Route = createFileRoute("/dashboard/settings/")({
  component: OrgGeneral,
});

function OrgGeneral() {
  const { org, isAdmin } = useOrg();

  if (org === undefined) return <SettingsPageSkeleton sections={[["field", "block"], ["field"]]} />;

  if (org === null) throw notFound();

  return <OrgGeneralSettings key={org._id} org={org} isAdmin={isAdmin} />;
}
