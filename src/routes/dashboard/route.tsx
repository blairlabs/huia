import { Navigate, Outlet, createFileRoute } from "@tanstack/react-router";
import { useConvexAuth } from "convex/react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { useAuth } from "@/lib/auth";
import { Splash } from "@/components/splash";
import { DashboardLayout } from "@/components/dashboard/dashboard-layout";
import { NoAccess } from "@/components/dashboard/no-access";
import { orgAccentCss } from "@/lib/org-accent";

export const Route = createFileRoute("/dashboard")({ component: DashboardRoot });

function DashboardRoot() {
  const { isLoading, isAuthenticated } = useAuth();
  const convexAuth = useConvexAuth();

  if (!isLoading && !isAuthenticated) return <Navigate to="/login" />;

  if (!convexAuth.isAuthenticated) return <Splash />;

  return <DashboardSession />;
}

function DashboardSession() {
  const { data: user } = useQuery(convexQuery(api.users.current));
  const { data: role } = useQuery(convexQuery(api.memberships.current));

  const { data: org } = useQuery(
    convexQuery(api.organizations.get, role === "admin" ? {} : "skip"),
  );

  if (!user || role === undefined) return <Splash />;

  if (role === null) return <NoAccess />;

  return (
    <DashboardLayout accentCss={org ? orgAccentCss(org) : null}>
      <Outlet />
    </DashboardLayout>
  );
}
