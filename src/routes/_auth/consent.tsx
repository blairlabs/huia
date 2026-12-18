import { createFileRoute, useLocation } from "@tanstack/react-router";
import { z } from "zod";
import { ConsentScreen } from "@/features/auth/consent-screen";
import { parseConsentRequest } from "@/features/auth/consent-request";

/** Route rendering the OAuth consent screen for connecting an AI assistant to Huia. */
export const Route = createFileRoute("/_auth/consent")({
  validateSearch: z.looseObject({}),
  component: Consent,
});

function Consent() {
  const searchStr = useLocation({ select: (location) => location.searchStr });

  return <ConsentScreen request={parseConsentRequest(searchStr)} />;
}
