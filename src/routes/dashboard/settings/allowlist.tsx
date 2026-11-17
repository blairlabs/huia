import { convexQuery } from "@convex-dev/react-query";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { api } from "@/convex/_generated/api";
import { SettingsPageSkeleton } from "@/components/settings/settings-skeleton";
import { AllowlistSettings } from "@/features/organisation/allowlist-settings";
import { useOrg } from "@/lib/use-org";

export const Route = createFileRoute("/dashboard/settings/allowlist")({
  component: OrgAllowlist,
});

function OrgAllowlist() {
  const { org } = useOrg();
  const { data: settings } = useQuery(convexQuery(api.allowlist.getSettings, {}));

  if (org === undefined || settings === undefined) {
    return <SettingsPageSkeleton sections={[2, 2, 2]} />;
  }

  if (org === null) throw notFound();

  return <AllowlistSettings settings={settings} timeZone={org.timeZone} />;
}
