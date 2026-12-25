import { Outlet, createFileRoute, notFound } from "@tanstack/react-router";
import { PageLoading } from "@/components/page-loading";
import { RouteErrorScreen } from "@/components/route-error";
import { eventByIdQuery, organizationQuery } from "@/lib/convex-queries";
import { loadDashboardRoute } from "@/lib/dashboard-load";
import { asId } from "@/shared/ids";
import { useEvent } from "@/lib/use-event";
import { useOrg } from "@/lib/use-org";

/** Layout route preloading the Organisation and Event for nested Event settings pages. */
export const Route = createFileRoute("/dashboard/events/$event/settings")({
  loader: {
    staleReloadMode: "blocking",
    handler: (args) =>
      loadDashboardRoute(args, async ({ query }) => {
        await Promise.all([
          query(organizationQuery()),
          query(eventByIdQuery(asId<"events">(args.params.event))),
        ]);
      }),
  },
  errorComponent: RouteErrorScreen,
  component: EventSettingsLayout,
});

function EventSettingsLayout() {
  const { org } = useOrg();
  const { event } = useEvent();

  if (event === undefined || org === undefined) {
    return <PageLoading label="Loading event settings" />;
  }

  if (!event || !org) throw notFound();

  return <Outlet />;
}
