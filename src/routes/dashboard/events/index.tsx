import { createFileRoute, notFound } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { CalendarIcon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { ContentPage } from "@/components/content-page";
import { PageLoading } from "@/components/page-loading";
import { RouteErrorScreen } from "@/components/route-error";
import { EventsTable } from "@/features/events/events-table";
import { CreateEventDialog } from "@/features/events/create-event-dialog";
import { organizationQuery } from "@/lib/convex-queries";
import { loadDashboardRoute } from "@/lib/dashboard-load";
import { useOrg } from "@/lib/use-org";
import { EmptyState } from "@/components/empty-state";

/** Dashboard Events list route showing the Organisation's Events and creation action for Admins. */
export const Route = createFileRoute("/dashboard/events/")({
  codeSplitGroupings: [["component"]],
  loader: {
    staleReloadMode: "blocking",
    handler: (args) =>
      loadDashboardRoute(args, async ({ query }) => {
        await Promise.all([
          query(organizationQuery()),
          query(convexQuery(api.events.queries.listForOrg, {})),
        ]);
      }),
  },
  errorComponent: RouteErrorScreen,
  component: EventsList,
});

function EventsList() {
  const { org, can } = useOrg();
  const canManageEvents = can("events:manage");
  const openToCheckIn = !can("analytics:read");

  const { data: events } = useQuery(convexQuery(api.events.queries.listForOrg, {}));

  const isLoading = org === undefined || events === undefined;
  const isNotFound = org === null;

  if (isLoading) return <PageLoading label="Loading events" />;

  if (isNotFound) throw notFound();

  const hasEvents = events.rows.length > 0;

  return (
    <ContentPage title="Events" action={canManageEvents ? <CreateEventDialog /> : null}>
      {hasEvents ? (
        <EventsTable events={events.rows} timeZone={org.timeZone} openToCheckIn={openToCheckIn} />
      ) : (
        <EmptyState
          bordered
          icon={CalendarIcon}
          title="No events yet"
          description={
            canManageEvents
              ? "Create your first event."
              : "Published events will appear here when they are ready for check-in."
          }
          action={canManageEvents ? <CreateEventDialog compact /> : undefined}
        />
      )}
    </ContentPage>
  );
}
