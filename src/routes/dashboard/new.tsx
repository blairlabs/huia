import { createFileRoute } from "@tanstack/react-router";
import { Brand } from "@/components/brand";
import { NewOrganisationForm } from "@/components/forms/new-organisation-form";
import { Muted, PageTitle, Stack } from "@/components/primitives";

export const Route = createFileRoute("/dashboard/new")({ component: NewOrg });

function NewOrg() {
  return (
    <div className="flex min-h-svh items-center justify-center p-6">
      <Stack gap={6} className="w-full max-w-sm">
        <Brand to="/home" />
        <Stack gap={1}>
          <PageTitle>Create an organisation</PageTitle>
          <Muted>Your organisation is the home for your events and team.</Muted>
        </Stack>
        <NewOrganisationForm />
      </Stack>
    </div>
  );
}
