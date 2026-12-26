import { Navigate, Outlet, createFileRoute } from "@tanstack/react-router";
import { Suspense, lazy, useEffect, useState } from "react";
import { useConvexAuth } from "convex/react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { currentUserQuery, organizationQuery } from "@/lib/convex-queries";
import { startDashboardLoads } from "@/lib/dashboard-load";
import { DashboardLayout } from "@/components/shell/dashboard-layout";
import { dashboardRedirectForAccess } from "@/components/shell/dashboard-route-guard";
import { ShellFrame } from "@/components/shell/shell-frame";
import { orgAccentCss } from "@/lib/org-accent";
import { useDashboardPathname } from "@/components/shell/use-dashboard-pathname";

const lazyNoAccess = () =>
  lazy(() =>
    import("@/components/shell/no-access").then((module) => ({ default: module.NoAccess })),
  );

/** Authenticated dashboard layout route enforcing Membership access and role-based redirects. */
export const Route = createFileRoute("/dashboard")({ component: DashboardRoot });

function DashboardRoot() {
  const { isLoading, isAuthenticated } = useConvexAuth();

  if (isLoading) return <ShellFrame />;

  if (!isAuthenticated) return <Navigate to="/login" />;

  return <DashboardSession />;
}

function DashboardSession() {
  const pathname = useDashboardPathname();
  const { dashboardLoads, queryClient } = Route.useRouteContext();
  const { data: user } = useQuery(currentUserQuery());
  const { data: access } = useQuery(convexQuery(api.memberships.current));

  const { data: org } = useQuery(organizationQuery(access?.kind === "member"));
  const memberId = access?.kind === "member" ? user?._id : undefined;

  useEffect(() => {
    if (memberId) return startDashboardLoads({ dashboardLoads, queryClient });
  }, [dashboardLoads, queryClient, memberId]);

  if (!user || access === undefined) return <ShellFrame />;

  if (access.kind !== "member") return <NoAccessScreen />;

  const redirectTo = dashboardRedirectForAccess(pathname, access, org);

  if (redirectTo) return <Navigate to={redirectTo} replace />;

  return (
    <DashboardLayout accentCss={org ? orgAccentCss(org) : null} isOrgReady={org !== undefined}>
      <Outlet />
    </DashboardLayout>
  );
}

/**
 * Loads `NoAccess` on its own: only users without a Membership see it, and it brings in the profile settings controls.
 *
 * `lazy` keeps a failed download for good, so each mount makes its own, which lets "Try again" download it again.
 */
function NoAccessScreen() {
  const [NoAccess] = useState(lazyNoAccess);

  return (
    <Suspense fallback={<ShellFrame />}>
      <NoAccess />
    </Suspense>
  );
}
