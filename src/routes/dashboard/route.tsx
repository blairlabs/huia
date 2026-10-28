import { Navigate, Outlet, createFileRoute } from "@tanstack/react-router";
import { useConvexAuth, useQuery } from "convex/react";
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
  const user = useQuery(api.users.current);
  const role = useQuery(api.memberships.current);
  const org = useQuery(api.organizations.get, role === "admin" ? {} : "skip");

  if (!isLoading && !isAuthenticated) return <Navigate to="/login" />;

  // The dashboard subtree is client-only. On the server Convex reports
  // isAuthenticated as false, so this renders Splash and the children never
  // server-render. Browser-only reads below this gate (matchMedia, Date.now)
  // depend on that; anything mounted above it must stay SSR-safe.
  // Wait for Convex to validate the token before mounting children. The OIDC
  // session resolves slightly earlier; rendering in that gap fires
  // membership-gated queries without an identity, which throw.
  if (!convexAuth.isAuthenticated) return <Splash />;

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
