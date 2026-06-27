import { createFileRoute, notFound } from "@tanstack/react-router";
import { RegistrationForm } from "@/components/forms/registration-form";
import { RegistrationSkeleton } from "@/components/public/skeletons";
import { usePublicEvent } from "@/lib/use-public-event";

export const Route = createFileRoute("/$org/$event/register")({
  component: Register,
});

function Register() {
  const { org, event } = Route.useParams();
  const data = usePublicEvent(org, event);

  if (data === undefined) return <RegistrationSkeleton />;
  if (data === null) throw notFound();
  if (!data.event.registrationOpen)
    return (
      <p className="flex min-h-svh items-center justify-center text-sm text-muted-foreground">
        Registration isn't available.
      </p>
    );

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
