import { createFileRoute } from "@tanstack/react-router";
import { RouteErrorScreen } from "@/components/route-error";
import { CheckInPage } from "@/features/check-in/check-in-page";
import { eventByIdQuery } from "@/lib/convex-queries";
import { loadDashboardRoute } from "@/lib/dashboard-load";
import { asId } from "@/shared/ids";

/** Dashboard route for performing and undoing Ticket Check-in across an Event's Check-in sessions. */
export const Route = createFileRoute("/dashboard/events/$event/check-in")({
  codeSplitGroupings: [["component"]],
  loader: {
    staleReloadMode: "blocking",
    handler: (args) =>
      loadDashboardRoute(args, async ({ query }) => {
        await query(eventByIdQuery(asId<"events">(args.params.event)));
      }),
  },
  errorComponent: RouteErrorScreen,
  component: CheckInPage,
});
