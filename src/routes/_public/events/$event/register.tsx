import { createFileRoute, notFound } from "@tanstack/react-router";
import { z } from "zod";
import { publicEventQuery } from "@/features/public-event/use-public-event";
import { PublicEventPage } from "@/features/public-event/public-event-page";
import { registrationFormLoader } from "@/features/public-event/registration-form-loaders";
import { RegistrationForm } from "@/features/registration/registration-form";
import { useCheckoutCancellation } from "@/features/registration/use-checkout-cancellation";
import { publicEventHead } from "@/features/public-event/public-event-seo";
import { env } from "@/lib/env";

const searchSchema = z.object({
  checkout: z.string().optional().catch(undefined),
});

/** Public page route for an Event that opens directly into the Registration or Waitlist form. */
export const Route = createFileRoute("/_public/events/$event/register")({
  staticData: { cover: "prism" },
  validateSearch: searchSchema,
  loader: async ({ context, params }) => {
    const data = await context.queryClient.query({
      ...publicEventQuery(params.event),
      staleTime: "static",
    });

    if (data === null) throw notFound();

    return {
      loaded: data,
      head: publicEventHead(
        env.VITE_APP_URL,
        data,
        `Register · ${data.event.name} · ${data.org.name}`,
      ),
    };
  },
  head: ({ loaderData }) => loaderData?.head ?? {},
  component: RegisterRoute,
});

/** Imports the form statically, so this route's chunk preloads it alongside the page. */
function RegisterRoute() {
  const { event } = Route.useParams();
  const { checkout } = Route.useSearch();
  const { loaded } = Route.useLoaderData();

  useCheckoutCancellation(event, checkout);
  registrationFormLoader.provide(RegistrationForm);

  return <PublicEventPage event={event} loaded={loaded} startRegistering />;
}
