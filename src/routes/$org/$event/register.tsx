import { createFileRoute, notFound } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { RegistrationForm } from "@/components/forms/registration-form";
import { CenteredMessage } from "@/components/primitives";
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

  if (isLoading) return <CenteredMessage className="min-h-svh">Loading…</CenteredMessage>;
  if (isNotFound) return notFound();
  if (!data.event.registrationOpen)
    return <CenteredMessage className="min-h-svh">Registration isn't available.</CenteredMessage>;

  return (
    <RegistrationForm org={org} event={event} eventName={data.event.name} fields={data.fields} />
  );
}
