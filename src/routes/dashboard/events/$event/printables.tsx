import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { PrintablesPage } from "@/features/printables/printables-page";
import { PRINTABLE_KINDS } from "@/shared/printable-kinds";

const searchSchema = z.object({
  ids: z.string().optional(),
  kind: z.enum(PRINTABLE_KINDS).optional().catch(undefined),
});

export const Route = createFileRoute("/dashboard/events/$event/printables")({
  validateSearch: searchSchema,
  component: PrintablesRoute,
});

function PrintablesRoute() {
  const { ids, kind } = Route.useSearch();
  const navigate = Route.useNavigate();

  return (
    <PrintablesPage
      ids={ids}
      kind={kind ?? "badge"}
      onKindChange={(next) =>
        void navigate({
          search: (prev) => ({ ...prev, kind: next === "badge" ? undefined : next }),
          replace: true,
        })
      }
    />
  );
}
