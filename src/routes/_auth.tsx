import { Outlet, createFileRoute } from "@tanstack/react-router";
import { NOINDEX_META } from "@/lib/seo";

/** Centered noindex layout route wrapping sign-in and OAuth consent screens. */
export const Route = createFileRoute("/_auth")({
  head: () => ({ meta: [NOINDEX_META] }),
  component: AuthRouteLayout,
});

function AuthRouteLayout() {
  return (
    <div className="flex min-h-svh items-center justify-center">
      <Outlet />
    </div>
  );
}
