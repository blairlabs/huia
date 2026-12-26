import { createFileRoute, notFound } from "@tanstack/react-router";
import { OrganizationPage } from "@/features/organization/organization-page";
import { orgPageQuery, publicEventsNow, publicEventsQuery } from "@/features/organization/queries";
import { organizationPageHead } from "@/features/organization/organization-seo";
import { env } from "@/lib/env";

/** Organisation page route at `/` preloading branding, upcoming public Events, and SEO head metadata. */
export const Route = createFileRoute("/_public/")({
  staticData: { cover: "organisation" },
  loader: async ({ context }) => {
    const eventsNow = publicEventsNow();

    const [page] = await Promise.all([
      context.queryClient.query({ ...orgPageQuery, staleTime: "static" }),
      context.queryClient.query({ ...publicEventsQuery(eventsNow, null), staleTime: "static" }),
    ]);

    if (page === null) throw notFound();

    return { eventsNow, head: organizationPageHead(env.VITE_APP_URL, page.org) };
  },
  head: ({ loaderData }) => loaderData?.head ?? {},
  component: OrganizationRoute,
});

function OrganizationRoute() {
  const { eventsNow } = Route.useLoaderData();

  return <OrganizationPage eventsNow={eventsNow} />;
}
