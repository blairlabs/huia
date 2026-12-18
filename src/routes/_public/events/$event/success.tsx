import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { RegistrationSuccessPage } from "@/features/registration/registration-success-page";
import { NOINDEX_META } from "@/lib/seo";

const searchSchema = z.object({
  cs: z.string().optional(),
});

/** Noindex Stripe Checkout return route showing the outcome of the Checkout session in `cs`. */
export const Route = createFileRoute("/_public/events/$event/success")({
  staticData: { cover: "tall" },
  validateSearch: searchSchema,
  head: () => ({ meta: [NOINDEX_META] }),
  component: RegistrationSuccessRoute,
});

function RegistrationSuccessRoute() {
  const { event } = Route.useParams();
  const { cs } = Route.useSearch();

  return <RegistrationSuccessPage event={event} stripeSessionId={cs} />;
}
