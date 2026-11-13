import { createFileRoute, notFound } from "@tanstack/react-router";
import { RegistrationForm } from "@/features/registration/registration-form";
import { Container, Stack } from "@/components/layout";
import { PublicRegisterBreadcrumb } from "@/components/public/public-breadcrumbs";
import { PublicPage } from "@/components/public/public-page";
import { PolicyLinks } from "@/components/public/policy-links";
import { Text } from "@/components/text";
import {
  publicEventQuery,
  usePublicEvent,
  type PublicEvent,
} from "@/features/public-event/use-public-event";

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

function UnavailableRegistration({
  org,
  eventSlug,
  eventName,
  title,
  description,
}: {
  org: PublicEvent["org"];
  eventSlug: string;
  eventName: string;
  title: string;
  description: string;
}) {
  return (
    <PublicPage org={org}>
      <Container size="5xl">
        <div className="mb-8">
          <PublicRegisterBreadcrumb org={org} eventSlug={eventSlug} eventName={eventName} />
        </div>
        <Stack gap={3}>
          <Text variant="title">{title}</Text>
          <Text variant="muted">{description}</Text>
          <PolicyLinks org={org} className="text-muted-foreground" />
        </Stack>
      </Container>
    </PublicPage>
  );
}

function Register() {
  const { event } = Route.useParams();
  const view = usePublicEvent(event);

  if (view === null) throw notFound();

  const { publicEvent: data, availability } = view;

  if (availability.kind !== "accepting-available") {
    const full = availability.kind === "accepting-full";

    return (
      <UnavailableRegistration
        org={data.org}
        eventSlug={event}
        eventName={data.event.name}
        title={full ? "This event is full" : "Registration is closed"}
        description={
          full
            ? `Every spot for ${data.event.name} has been taken.`
            : `Registration isn't available for ${data.event.name}.`
        }
      />
    );
  }

  return (
    <PublicPage org={data.org}>
      <RegistrationForm event={data.event} fields={data.fields} org={data.org} />
    </PublicPage>
  );
}
