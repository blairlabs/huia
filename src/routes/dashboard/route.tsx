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

  // The dashboard subtree is client-only. On the server Convex reports
  // isAuthenticated as false, so this renders Splash and the children never
  // server-render. Browser-only reads below this gate (matchMedia, Date.now)
  // depend on that; anything mounted above it must stay SSR-safe.
  // Wait for Convex to validate the token before mounting queries. The OIDC
  // session resolves slightly earlier; rendering in that gap fires
  // membership-gated queries without an identity, which throw.
  if (!convexAuth.isAuthenticated) return <Splash />;

  return <DashboardSession />;
}

function DashboardSession() {
  const { data: user } = useQuery(convexQuery(api.users.current));
  const { data: role } = useQuery(convexQuery(api.memberships.current));

  const { data: org } = useQuery(
    convexQuery(api.organizations.get, role === "admin" ? {} : "skip"),
  );

  // Wait for users.ensureCurrent to create the row on first sign-in, so an
  // admin never flashes the holding screen before their membership lands.
  if (!user || role === undefined) return <Splash />;

  // Signed in, but no admin has granted access yet.
  if (role === null) return <NoAccess />;

  return (
    <DashboardLayout accentCss={org ? orgAccentCss(org) : null}>
      <Outlet />
    </DashboardLayout>
  );
}
