import { createFileRoute } from "@tanstack/react-router";
import { PrintablesList } from "@/features/printables/printables-list";
import { printablesSearchSchema } from "@/features/printables/printables-search";
import { useEvent } from "@/lib/use-event";

export const Route = createFileRoute("/dashboard/events/$event/printables/")({
  validateSearch: printablesSearchSchema,
  component: PrintablesRoute,
});

function PrintablesRoute() {
  const { ids } = Route.useSearch();
  const { eventId } = useEvent();

  return <PrintablesList eventId={eventId} ids={ids} />;
}
