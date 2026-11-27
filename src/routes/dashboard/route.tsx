import { Navigate, Outlet, createFileRoute } from "@tanstack/react-router";
import { useEffect } from "react";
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
import { useDashboardPathname } from "@/components/shell/use-dashboard-pathname";
import { startAdminEventLoads } from "@/features/events/admin-event-load";

export const Route = createFileRoute("/dashboard")({ component: DashboardRoot });

function DashboardRoot() {
  const { isLoading, isAuthenticated } = useConvexAuth();

  if (isLoading) return <Splash />;

  if (!isAuthenticated) return <Navigate to="/login" />;

  return <DashboardSession />;
}

function DashboardSession() {
  const pathname = useDashboardPathname();
  const { adminEventLoads, queryClient } = Route.useRouteContext();
  const { data: user } = useQuery(currentUserQuery());
  const { data: access } = useQuery(convexQuery(api.memberships.current));

  const { data: org } = useQuery(organisationQuery(access?.kind === "member"));
  const memberId = access?.kind === "member" ? user?._id : undefined;

  useEffect(() => {
    if (memberId) return startAdminEventLoads({ adminEventLoads, queryClient });
  }, [adminEventLoads, queryClient, memberId]);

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
