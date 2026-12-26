import { Navigate, Outlet, createFileRoute } from "@tanstack/react-router";
import { createIsomorphicFn } from "@tanstack/react-start";
import { Suspense, lazy, useEffect, useState } from "react";
import { useConvexAuth } from "convex/react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { currentUserQuery, organizationQuery } from "@/lib/convex-queries";
import { startDashboardLoads } from "@/lib/dashboard-load";
import type { PageConvexToken } from "@/lib/page-convex-token";
import { DashboardLayout } from "@/components/shell/dashboard-layout";
import { dashboardRedirectForAccess } from "@/components/shell/dashboard-route-guard";
import { ShellFrame } from "@/components/shell/shell-frame";
import { useEarlyPageQueries } from "@/lib/use-early-page-queries";
import { orgAccentCss } from "@/lib/org-accent";
import { useDashboardPathname } from "@/components/shell/use-dashboard-pathname";

const lazyNoAccess = () =>
  lazy(() =>
    import("@/components/shell/no-access").then((module) => ({ default: module.NoAccess })),
  );

/**
 * Starts fetching the Convex token for the session of the page being rendered, without waiting for
 * it, and marks a page that will carry one as private. In the browser it does nothing: the provider
 * uses only the token the server render streamed.
 */
const startConvexToken = createIsomorphicFn()
  .server(async (pageConvexToken: PageConvexToken) => {
    const [{ getRequest, getRequestIP, setResponseHeader }, { startPageConvexToken }] =
      await Promise.all([import("@tanstack/react-start/server"), import("@/lib/auth-server")]);

    const pending = startPageConvexToken(getRequest(), getRequestIP());

    if (!pending) return;

    pageConvexToken.pending = pending;
    setResponseHeader("Cache-Control", "private, no-store");
  })
  .client(() => {});

/** Authenticated dashboard layout route enforcing Membership access and role-based redirects. */
export const Route = createFileRoute("/dashboard")({
  beforeLoad: ({ context }) => startConvexToken(context.pageConvexToken),
  component: DashboardRoot,
});

function DashboardRoot() {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const { dashboardLoads, pageConvexToken } = Route.useRouteContext();
  const pathname = useDashboardPathname();
  useEarlyPageQueries({ pathname, openingPage: dashboardLoads.openingPage, pageConvexToken });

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
