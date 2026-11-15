import { createFileRoute, notFound } from "@tanstack/react-router";
import { DashboardContentSkeleton } from "@/components/skeletons/dashboard-content-skeleton";
import { useOrg } from "@/lib/use-org";
import { OverviewPage } from "@/features/overview/overview-page";

export const Route = createFileRoute("/dashboard/")({ component: OrgOverview });

function OrgOverview() {
  const { org } = useOrg();

  if (org === undefined) return <DashboardContentSkeleton />;

  if (org === null) throw notFound();

  return <OverviewPage org={org} />;
}
