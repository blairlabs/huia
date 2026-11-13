import { createFileRoute, notFound } from "@tanstack/react-router";
import { SettingsPageSkeleton } from "@/components/settings/settings-skeleton";
import { OrgPolicySettings } from "@/features/organisation/org-settings-pages";
import { useOrg } from "@/lib/use-org";

export const Route = createFileRoute("/dashboard/settings/policies")({
  component: OrgPolicies,
});

function OrgPolicies() {
  const { org, isAdmin } = useOrg();

  if (org === undefined) return <SettingsPageSkeleton sections={[3]} />;

  if (org === null) throw notFound();

  return <OrgPolicySettings key={org._id} org={org} isAdmin={isAdmin} />;
}
