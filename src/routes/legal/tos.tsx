import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/legal-page";

export const Route = createFileRoute("/legal/tos")({ component: Tos });

function Tos() {
  return (
    <LegalPage title="Terms of Service">
      <p>
        These terms govern your use of Lectern. By creating an organisation or registering for an
        event, you agree to use the platform lawfully and to respect the rights of other users and
        participants.
      </p>
      <p>
        Lectern is provided on an as-is basis during this initial release. Organisers are
        responsible for the accuracy of their event information and for handling participant data in
        line with applicable law.
      </p>
    </LegalPage>
  );
}
