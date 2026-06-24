import { createFileRoute } from "@tanstack/react-router";
import { GeneralSettings } from "@/components/settings/general-settings";

export const Route = createFileRoute("/dashboard/settings/")({
  component: GeneralSettings,
});
