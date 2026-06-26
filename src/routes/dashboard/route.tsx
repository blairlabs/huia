import { Navigate, Outlet, createFileRoute } from "@tanstack/react-router";
import { useConvexAuth } from "convex/react";
import { useAuth } from "@/lib/auth";
import { Splash } from "@/components/splash";

export const Route = createFileRoute("/dashboard")({ component: DashboardRoot });

function DashboardRoot() {
  const { isLoading, user } = useAuth();
  const { isAuthenticated } = useConvexAuth();
  if (!isLoading && !user) return <Navigate to="/login" />;
  // Wait for Convex to validate the token before mounting children. WorkOS auth
  // resolves slightly earlier; rendering the dashboard in that gap fires
  // membership-gated queries without an identity, which throw "Not a member".
  if (!isAuthenticated) return <Splash />;
  return <Outlet />;
}
