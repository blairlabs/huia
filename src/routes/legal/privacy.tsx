import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/legal-page";

export const Route = createFileRoute("/legal/privacy")({ component: Privacy });

function Privacy() {
  return (
    <LegalPage title="Privacy Policy">
      <p>
        We collect the information needed to run events: organiser accounts, organisation details,
        and the registration data participants submit. This data is used solely to operate the
        platform and deliver tickets and communications for the events you register for.
      </p>
      <p>
        Authentication is handled by WorkOS and transactional email by Resend. We do not sell
        personal information. Contact your event organiser to update or remove a registration.
      </p>
    </LegalPage>
  );
}
