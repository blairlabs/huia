import { Outlet, createFileRoute } from "@tanstack/react-router";
import { RequireAuth } from "@/components/require-auth";

export const Route = createFileRoute("/dashboard")({ component: DashboardRoot });

/** Auth gate for everything under /dashboard. */
function DashboardRoot() {
  return (
    <RequireAuth>
      <Outlet />
    </RequireAuth>
  );
}
