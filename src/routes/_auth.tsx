import { Outlet, createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_auth")({
  component: AuthRouteLayout,
});

function AuthRouteLayout() {
  return (
    <div className="flex min-h-svh items-center justify-center p-6">
      <Outlet />
    </div>
  );
}
