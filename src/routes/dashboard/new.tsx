import { createFileRoute } from "@tanstack/react-router";
import { Brand } from "@/components/brand";
import { NewOrganisationForm } from "@/components/forms/new-organisation-form";
import { Container, Stack } from "@/components/layout";
import { Text } from "@/components/text";

export const Route = createFileRoute("/dashboard/new")({ component: NewOrg });

function NewOrg() {
  return (
    <div className="flex min-h-svh items-center justify-center">
      <Container size="sm">
        <Stack gap={6}>
          <Brand to="/home" />
          <Stack gap={1}>
            <Text variant="title">Create an organisation</Text>
            <Text variant="muted">Your organisation is the home for your events and team.</Text>
          </Stack>
          <NewOrganisationForm />
        </Stack>
      </Container>
    </div>
  );
}
