import { createFileRoute } from "@tanstack/react-router";
import { PrintablesPage } from "@/features/printables/printables-page";

export const Route = createFileRoute("/dashboard/events/$event/printables")({
  component: PrintablesPage,
});
