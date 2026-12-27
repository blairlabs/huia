import { createFileRoute, notFound } from "@tanstack/react-router";
import { publicEventQuery } from "@/features/public-event/use-public-event";
import { PublicEventPage } from "@/features/public-event/public-event-page";
import { publicEventHead } from "@/features/public-event/public-event-seo";
import { env } from "@/lib/env";

/** Public page route for an Event, loading its details and SEO head metadata or throwing notFound when unavailable. */
export const Route = createFileRoute("/_public/events/$event/")({
  staticData: { cover: "prism" },
  loader: async ({ context, params }) => {
    const data = await context.queryClient.query({
      ...publicEventQuery(params.event),
      staleTime: "static",
    });

    if (data === null) throw notFound();

    return {
      loaded: data,
      head: publicEventHead(env.VITE_APP_URL, data, `${data.event.name} · ${data.org.name}`),
    };
  },
  head: ({ loaderData }) => loaderData?.head ?? {},
  component: PublicEventRoute,
});

function PublicEventRoute() {
  const { event } = Route.useParams();
  const { loaded } = Route.useLoaderData();

  return <PublicEventPage event={event} loaded={loaded} />;
}
