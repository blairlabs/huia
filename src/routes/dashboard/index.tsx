import { createFileRoute, notFound } from "@tanstack/react-router";
import { OverviewSkeleton } from "@/features/overview/overview-skeleton";
import { useOrg } from "@/lib/use-org";
import { OverviewPage } from "@/features/overview/overview-page";

export const Route = createFileRoute("/dashboard/")({ component: OrgOverview });

function OrgOverview() {
  const { org } = useOrg();

  if (org === undefined) return <OverviewSkeleton />;

  if (org === null) throw notFound();

  return <OverviewPage org={org} />;
}
