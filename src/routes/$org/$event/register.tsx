import { createFileRoute, notFound } from "@tanstack/react-router";
import { z } from "zod";
import { RegistrationForm } from "@/components/forms/registration-form";
import { Container, Stack } from "@/components/layout";
import { PublicRegisterBreadcrumb } from "@/components/public/public-breadcrumbs";
import { Text } from "@/components/text";
import { RegistrationSkeleton } from "@/components/public/skeletons";
import { isAcceptingRegistrations } from "@/convex/lib/eventStatus";
import { isCheckoutAttemptKey } from "@/convex/lib/checkoutAttempt";
import { usePublicEvent } from "@/lib/use-public-event";

// `attempt` is set by Stripe's cancel URL (and before redirecting to Stripe) so
// the form resumes the same checkout attempt. Anything that isn't a valid key
// is dropped rather than failing the page.
const searchSchema = z.object({
  attempt: z.string().refine(isCheckoutAttemptKey).optional().catch(undefined),
});

export const Route = createFileRoute("/$org/$event/register")({
  validateSearch: searchSchema,
  component: Register,
});

function Register() {
  const { org, event } = Route.useParams();
  const { attempt } = Route.useSearch();
  const data = usePublicEvent(org, event);

  if (data === undefined) return <RegistrationSkeleton />;
  if (data === null) throw notFound();
  if (!isAcceptingRegistrations(data.event.status)) {
    return (
      <Container size="5xl">
        <div className="mb-8">
          <PublicRegisterBreadcrumb org={data.org} eventSlug={event} eventName={data.event.name} />
        </div>
        <Stack gap={3}>
          <Text variant="title">Registration is closed</Text>
          <Text variant="muted">Registration isn't available for {data.event.name}.</Text>
        </Stack>
      </Container>
    );
  }

  return (
    <RegistrationForm
      org={org}
      event={event}
      eventName={data.event.name}
      fields={data.fields}
      ticketPriceCents={data.event.ticketPriceCents}
      organisation={data.org}
      resumeAttempt={attempt}
    />
  );
}
