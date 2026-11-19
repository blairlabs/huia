import { createFileRoute } from "@tanstack/react-router";
import { DevMailboxPage } from "@/features/dev-mailbox/dev-mailbox-page";

export const Route = createFileRoute("/dev/mailbox")({
  head: () => ({ meta: [{ title: "Mailbox · Trestle" }] }),
  component: DevMailboxPage,
});
