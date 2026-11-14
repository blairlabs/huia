import { createFileRoute, notFound } from "@tanstack/react-router";
import { todayInTimeZone } from "@/shared/time-zone";
import { OrganisationPage } from "@/features/organisation/organisation-page";
import { orgPageQuery, publicEventsQuery } from "@/features/organisation/queries";

export const Route = createFileRoute("/")({
  loader: async ({ context }) => {
    const page = await context.queryClient.query({ ...orgPageQuery, staleTime: "static" });

    if (page === null) throw notFound();

    const today = todayInTimeZone(page.org.timeZone);

    await context.queryClient.query({
      ...publicEventsQuery(today, null),
      staleTime: "static",
    });

    return { title: page.org.name };
  },
  head: ({ loaderData }) => ({ meta: loaderData ? [{ title: loaderData.title }] : [] }),
  component: OrganisationPage,
});
