import { Navigate, Outlet, createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/dashboard")({ component: DashboardRoot });

/**
 * Auth gate for everything under /dashboard. Renders through while the session
 * resolves so nested layouts can paint their shell + skeletons immediately;
 * only a confirmed-unauthenticated visitor is redirected to login.
 */
function DashboardRoot() {
  const { isLoading, user } = useAuth();
  if (!isLoading && !user) return <Navigate to="/login" />;
  return <Outlet />;
}
