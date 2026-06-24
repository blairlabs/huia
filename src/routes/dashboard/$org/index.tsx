import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { CenteredMessage, PageTitle, Stack } from "@/components/primitives";
import { StatCard } from "@/components/dashboard/stat-card";
import { DashboardContentSkeleton } from "@/components/dashboard/skeletons";
import { useOrg } from "@/lib/use-org";

export const Route = createFileRoute("/dashboard/$org/")({ component: OrgHome });

function OrgHome() {
  const { org } = useOrg();
  const stats = useQuery(api.analytics.forOrg, org ? { orgId: org._id } : "skip");

  const isLoading = org === undefined;
  const isNotFound = org === null;
  const isStatsLoading = stats === undefined;

  if (isLoading) return <DashboardContentSkeleton />;
  if (isNotFound) return <CenteredMessage>Organisation not found.</CenteredMessage>;

  return (
    <Stack gap={6}>
      <PageTitle>{org.name}</PageTitle>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Events" value={stats?.events} loading={isStatsLoading} />
        <StatCard label="Published" value={stats?.publishedEvents} loading={isStatsLoading} />
        <StatCard
          label="Registrations"
          value={stats?.totalRegistrations}
          loading={isStatsLoading}
        />
        <StatCard label="Checked in" value={stats?.totalCheckedIn} loading={isStatsLoading} />
      </div>
    </Stack>
  );
}
