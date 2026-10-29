import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { PrintablesPage } from "@/features/printables/printables-page";

const searchSchema = z.object({
  ids: z.string().optional(),
});

export const Route = createFileRoute("/dashboard/events/$event/printables")({
  validateSearch: searchSchema,
  component: PrintablesRoute,
});

function PrintablesRoute() {
  const { ids } = Route.useSearch();

  return <PrintablesPage ids={ids} />;
}
