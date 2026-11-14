import { createFileRoute, notFound } from "@tanstack/react-router";
import { publicEventQuery } from "@/features/public-event/use-public-event";
import { PublicEventPage } from "@/features/public-event/public-event-page";

export const Route = createFileRoute("/events/$event/")({
  loader: async ({ context, params }) => {
    const data = await context.queryClient.query({
      ...publicEventQuery(params.event),
      staleTime: "static",
    });

    if (data === null) throw notFound();

    return { title: `${data.event.name} · ${data.org.name}` };
  },
  head: ({ loaderData }) => ({ meta: loaderData ? [{ title: loaderData.title }] : [] }),
  component: PublicEventRoute,
});

function PublicEventRoute() {
  const { event } = Route.useParams();

  return <PublicEventPage event={event} />;
}
