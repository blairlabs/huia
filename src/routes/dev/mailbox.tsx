import { createFileRoute } from "@tanstack/react-router";
import { DevMailboxPage } from "@/features/dev-mailbox/dev-mailbox-page";

/** Local development mailbox route for inspecting captured emails and simulating bounces or complaints. */
export const Route = createFileRoute("/dev/mailbox")({
  head: () => ({ meta: [{ title: "Mailbox · Huia" }] }),
  component: DevMailboxPage,
});
