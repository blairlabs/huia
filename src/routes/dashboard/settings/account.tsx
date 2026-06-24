import { createFileRoute } from "@tanstack/react-router";
import { AccountSettings } from "@/components/account/account-settings";

export const Route = createFileRoute("/dashboard/settings/account")({
  component: AccountSettings,
});
