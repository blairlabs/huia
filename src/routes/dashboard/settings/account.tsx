import { createFileRoute } from "@tanstack/react-router";
import { RouteErrorScreen } from "@/components/route-error";
import { AccountSettings } from "@/features/account/account-settings";
import { currentUserQuery } from "@/lib/convex-queries";
import { loadDashboardRoute } from "@/lib/dashboard-load";

/** Personal account settings route for profile details and theme preferences. */
export const Route = createFileRoute("/dashboard/settings/account")({
  codeSplitGroupings: [["component"]],
  loader: {
    staleReloadMode: "blocking",
    handler: (args) =>
      loadDashboardRoute(args, async ({ query }) => {
        await query(currentUserQuery());
      }),
  },
  errorComponent: RouteErrorScreen,
  component: AccountSettings,
});
