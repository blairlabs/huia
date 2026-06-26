import { createFileRoute, notFound } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { RegistrationForm } from "@/components/forms/registration-form";
import { RegistrationSkeleton } from "@/components/public/skeletons";
import { api } from "@/convex/_generated/api";

export const Route = createFileRoute("/$org/$event/register")({
  component: Register,
});

function Register() {
  const { org, event } = Route.useParams();
  const data = useQuery(api.events.getPublic, {
    orgSlug: org,
    eventSlug: event,
  });

  const isLoading = data === undefined;
  const isNotFound = data === null;

  if (isLoading) return <RegistrationSkeleton />;
  if (isNotFound) throw notFound();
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
