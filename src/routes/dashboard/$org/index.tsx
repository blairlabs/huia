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

  if (org === undefined) return <DashboardContentSkeleton />;
  if (org === null) return <CenteredMessage>Organisation not found.</CenteredMessage>;

  const loading = stats === undefined;
  return (
    <Stack gap={6}>
      <PageTitle>{org.name}</PageTitle>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Events" value={stats?.events} loading={loading} />
        <StatCard label="Published" value={stats?.publishedEvents} loading={loading} />
        <StatCard label="Registrations" value={stats?.totalRegistrations} loading={loading} />
        <StatCard label="Checked in" value={stats?.totalCheckedIn} loading={loading} />
      </div>
    </Stack>
  );
}
