import { createFileRoute, notFound } from "@tanstack/react-router";
import { publicEventQuery } from "@/features/public-event/use-public-event";
import { PublicEventPage } from "@/features/public-event/public-event-page";
import { publicEventHead } from "@/features/public-event/public-event-seo";
import { env } from "@/lib/env";

/** Public page route for an Event that opens directly into the Registration or Waitlist form. */
export const Route = createFileRoute("/_public/events/$event/register")({
  staticData: { cover: "prism" },
  loader: async ({ context, params }) => {
    const data = await context.queryClient.query({
      ...publicEventQuery(params.event),
      staleTime: "static",
    });

    if (data === null) throw notFound();

    return publicEventHead(
      env.VITE_APP_URL,
      data,
      `Register · ${data.event.name} · ${data.org.name}`,
    );
  },
  head: ({ loaderData }) => loaderData ?? {},
  component: RegisterRoute,
});

function RegisterRoute() {
  const { event } = Route.useParams();

  return <PublicEventPage event={event} startRegistering />;
}
