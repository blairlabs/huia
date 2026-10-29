import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { RegistrationSuccessPage } from "@/features/registration/registration-success-page";

const searchSchema = z.object({
  cs: z.string().optional(),
});

export const Route = createFileRoute("/events/$event/success")({
  validateSearch: searchSchema,
  component: RegistrationSuccessRoute,
});

function RegistrationSuccessRoute() {
  const { event } = Route.useParams();
  const { cs } = Route.useSearch();

  return <RegistrationSuccessPage event={event} stripeSessionId={cs} />;
}
