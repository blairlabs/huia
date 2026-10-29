import { createFileRoute, notFound } from "@tanstack/react-router";
import { RegistrationForm } from "@/features/registration/registration-form";
import { Container, Stack } from "@/components/layout";
import { PublicRegisterBreadcrumb } from "@/components/public/public-breadcrumbs";
import { PublicPage } from "@/components/public/public-page";
import { PolicyLinks } from "@/components/public/policy-links";
import { Text } from "@/components/text";
import { isAcceptingRegistrations } from "@/shared/event-status";
import { publicEventQuery, usePublicEvent } from "@/features/public-event/use-public-event";

export const Route = createFileRoute("/events/$event/register")({
  loader: async ({ context, params }) => {
    const data = await context.queryClient.query({
      ...publicEventQuery(params.event),
      staleTime: "static",
    });

    if (data === null) throw notFound();
  },
  component: Register,
});

function Register() {
  const { event } = Route.useParams();
  const { publicEvent: data, isFull } = usePublicEvent(event);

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

  if (isFull) {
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
