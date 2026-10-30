import { createFileRoute } from "@tanstack/react-router";
import { PrintablePage } from "@/features/printables/printables-page";
import { printablesSearchSchema } from "@/features/printables/printables-search";
import { asId } from "@/lib/ids";

export const Route = createFileRoute("/dashboard/events/$event/printables/$template")({
  validateSearch: printablesSearchSchema,
  component: PrintableRoute,
});

function PrintableRoute() {
  const { template } = Route.useParams();
  const { ids } = Route.useSearch();

  return (
    <PrintablePage key={template} ids={ids} templateId={asId<"printableTemplates">(template)} />
  );
}
