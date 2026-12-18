import { createFileRoute, notFound } from "@tanstack/react-router";
import { todayInTimeZone } from "@/shared/time-zone";
import { OrganizationPage } from "@/features/organization/organization-page";
import { orgPageQuery, publicEventsQuery } from "@/features/organization/queries";
import { organizationPageHead } from "@/features/organization/organization-seo";
import { env } from "@/lib/env";

/** Organisation page route at `/` preloading branding, upcoming public Events, and SEO head metadata. */
export const Route = createFileRoute("/_public/")({
  staticData: { cover: "organisation" },
  loader: async ({ context }) => {
    const page = await context.queryClient.query({ ...orgPageQuery, staleTime: "static" });

    if (page === null) throw notFound();

    const today = todayInTimeZone(page.org.timeZone);

    await context.queryClient.query({
      ...publicEventsQuery(today, null),
      staleTime: "static",
    });

    return organizationPageHead(env.VITE_APP_URL, page.org);
  },
  head: ({ loaderData }) => loaderData ?? {},
  component: OrganizationPage,
});
