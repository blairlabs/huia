import { Navigate, Outlet, createFileRoute } from "@tanstack/react-router";
import { useConvexAuth } from "convex/react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { useAuth } from "@/lib/auth-context";
import { currentUserQuery, organisationQuery } from "@/lib/convex-queries";
import { Splash } from "@/components/splash";
import { DashboardLayout } from "@/components/shell/dashboard-layout";
import { NoAccess } from "@/components/shell/no-access";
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
  const { data: user } = useQuery(currentUserQuery());
  const { data: isAdmin } = useQuery(convexQuery(api.memberships.current));

  const { data: org } = useQuery(organisationQuery(isAdmin === true));

  if (!user || isAdmin === undefined) return <Splash />;

  if (!isAdmin) return <NoAccess />;

  return (
    <DashboardLayout accentCss={org ? orgAccentCss(org) : null}>
      <Outlet />
    </DashboardLayout>
  );
}
