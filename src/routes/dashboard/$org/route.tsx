import { Outlet, createFileRoute } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { DashboardLayout } from "@/components/dashboard/dashboard-layout";
import { api } from "@/convex/_generated/api";
import { orgAccentCss } from "@/lib/org-accent";

export const Route = createFileRoute("/dashboard/$org")({ component: OrgLayout });

function OrgLayout() {
  const { org: slug } = Route.useParams();
  const org = useQuery(api.organizations.getBySlug, { slug });

  return (
    <DashboardLayout accentCss={org ? orgAccentCss(org) : null}>
      <Outlet />
    </DashboardLayout>
  );
}
