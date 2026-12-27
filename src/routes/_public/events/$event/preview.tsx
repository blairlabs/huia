import { createFileRoute, notFound } from "@tanstack/react-router";
import { z } from "zod";
import { PublicEventPreviewPage } from "@/features/public-event/public-event-page";
import { previewEventQuery } from "@/features/public-event/use-public-event";
import { NOINDEX_META } from "@/lib/seo";

const searchSchema = z.object({
  token: z.string().min(1).optional().catch(undefined),
});

/** Token-gated noindex preview route letting anyone with the preview link view a Draft Event's Public page. */
export const Route = createFileRoute("/_public/events/$event/preview")({
  staticData: { cover: "prism" },
  validateSearch: searchSchema,
  loaderDeps: ({ search }) => ({ token: search.token }),
  loader: async ({ context, params, deps }) => {
    if (!deps.token) throw notFound();

    const data = await context.queryClient.query({
      ...previewEventQuery(params.event, deps.token),
      staleTime: "static",
    });

    if (data === null) throw notFound();

    return data;
  },
  head: () => ({
    meta: [NOINDEX_META, { title: "Preview · Huia" }],
  }),
  component: PreviewRoute,
});

function PreviewRoute() {
  const { event } = Route.useParams();
  const { token } = Route.useSearch();
  const loaded = Route.useLoaderData();

  if (!token) throw notFound();

  return <PublicEventPreviewPage event={event} token={token} loaded={loaded} />;
}
