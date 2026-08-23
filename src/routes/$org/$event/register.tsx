import { createFileRoute, notFound } from "@tanstack/react-router";
import { RegistrationForm } from "@/components/forms/registration-form";
import { Container, Stack } from "@/components/layout";
import { PublicRegisterBreadcrumb } from "@/components/public/public-breadcrumbs";
import { Text } from "@/components/text";
import { RegistrationSkeleton } from "@/components/public/skeletons";
import { isAcceptingRegistrations } from "@/lib/event-status";
import { usePublicEvent } from "@/lib/use-public-event";

export const Route = createFileRoute("/$org/$event/register")({
  component: Register,
});

function Register() {
  const { org, event } = Route.useParams();
  const data = usePublicEvent(org, event);

  if (data === undefined) return <RegistrationSkeleton />;
  if (data === null) throw notFound();
  if (!isAcceptingRegistrations(data.event.status, data.event.registrationOpen)) {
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
    />
  );
}
