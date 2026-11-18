import { createFileRoute, notFound } from "@tanstack/react-router";
import { todayInTimeZone } from "@/shared/time-zone";
import { OrganisationPage } from "@/features/organisation/organisation-page";
import { orgPageQuery, publicEventsQuery } from "@/features/organisation/queries";
import { organisationPageHead } from "@/features/organisation/organisation-seo";
import { env } from "@/lib/env";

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

    return organisationPageHead(env.VITE_APP_URL, page.org);
  },
  head: ({ loaderData }) => loaderData ?? {},
  component: OrganisationPage,
});
