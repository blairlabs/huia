import { Navigate, Outlet, createFileRoute, useRouterState } from "@tanstack/react-router";
import { useConvexAuth } from "convex/react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { currentUserQuery, organisationQuery } from "@/lib/convex-queries";
import { Splash } from "@/components/splash";
import { DashboardLayout } from "@/components/shell/dashboard-layout";
import { dashboardRedirectForAccess } from "@/components/shell/dashboard-route-guard";
import { NoAccess } from "@/components/shell/no-access";
import { orgAccentCss } from "@/lib/org-accent";

export const Route = createFileRoute("/dashboard")({ component: DashboardRoot });

function DashboardRoot() {
  const { isLoading, isAuthenticated } = useConvexAuth();

  if (isLoading) return <Splash />;

  if (!isAuthenticated) return <Navigate to="/login" />;

  return <DashboardSession />;
}

function DashboardSession() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const { data: user } = useQuery(currentUserQuery());
  const { data: access } = useQuery(convexQuery(api.memberships.current));

  const { data: org } = useQuery(organisationQuery(access?.kind === "member"));

  if (!user || access === undefined) return <Splash />;

  if (access.kind !== "member") return <NoAccess />;

  const redirectTo = dashboardRedirectForAccess(pathname, access);

  if (redirectTo) return <Navigate to={redirectTo} replace />;

  return (
    <DashboardLayout accentCss={org ? orgAccentCss(org) : null}>
      <Outlet />
    </DashboardLayout>
  );
}
