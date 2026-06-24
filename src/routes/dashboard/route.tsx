import { Navigate, Outlet, createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/dashboard")({ component: DashboardRoot });

function DashboardRoot() {
  const { isLoading, user } = useAuth();
  if (!isLoading && !user) return <Navigate to="/login" />;
  return <Outlet />;
}
