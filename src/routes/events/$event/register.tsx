import { createFileRoute, notFound } from "@tanstack/react-router";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { RegistrationForm } from "@/components/forms/registration-form";
import { Container, Stack } from "@/components/layout";
import { PublicRegisterBreadcrumb } from "@/components/public/public-breadcrumbs";
import { PublicPage } from "@/components/public/public-page";
import { PolicyLinks } from "@/components/public/policy-links";
import { Text } from "@/components/text";
import { RegistrationSkeleton } from "@/components/public/skeletons";
import { isAcceptingRegistrations } from "@/convex/lib/eventStatus";
import { useHasCheckoutAttempt } from "@/lib/use-checkout-attempt";
import { usePublicEvent } from "@/lib/use-public-event";

export const Route = createFileRoute("/events/$event/register")({
  loader: async ({ context, params }) => {
    const data = await context.queryClient.query({
      ...convexQuery(api.events.getPublic, { eventSlug: params.event }),
      staleTime: "static",
    });

    if (data === null) throw notFound();
  },
  component: Register,
});

function Register() {
  const { event } = Route.useParams();
  const data = usePublicEvent(event);
  // Returning from Stripe's cancel URL with this tab's own pending Checkout:
  // its hold is the seat, so the form must stay reachable even when it reads full.
  const hasSavedAttempt = useHasCheckoutAttempt(event);

  if (data === undefined) return <RegistrationSkeleton />;

  if (data === null) throw notFound();

  if (!isAcceptingRegistrations(data.event.status)) {
    return (
      <PublicPage org={data.org}>
        <Container size="5xl">
          <div className="mb-8">
            <PublicRegisterBreadcrumb
              org={data.org}
              eventSlug={event}
              eventName={data.event.name}
            />
          </div>
          <Stack gap={3}>
            <Text variant="title">Registration is closed</Text>
            <Text variant="muted">Registration isn't available for {data.event.name}.</Text>
            <PolicyLinks org={data.org} className="text-muted-foreground" />
          </Stack>
        </Container>
      </PublicPage>
    );
  }

  if (data.event.spotsRemaining === 0 && !hasSavedAttempt) {
    return (
      <PublicPage org={data.org}>
        <Container size="5xl">
          <div className="mb-8">
            <PublicRegisterBreadcrumb
              org={data.org}
              eventSlug={event}
              eventName={data.event.name}
            />
          </div>
          <Stack gap={3}>
            <Text variant="title">This event is full</Text>
            <Text variant="muted">Every spot for {data.event.name} has been taken.</Text>
            <PolicyLinks org={data.org} className="text-muted-foreground" />
          </Stack>
        </Container>
      </PublicPage>
    );
  }

  return (
    <PublicPage org={data.org}>
      <RegistrationForm
        event={event}
        eventName={data.event.name}
        fields={data.fields}
        ticketPriceCents={data.event.ticketPriceCents}
        org={data.org}
      />
    </PublicPage>
  );
}
