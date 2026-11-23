import { useState } from "react";
import type { Infer } from "convex/values";
import { useSearchTermInput } from "@/hooks/use-search-term-input";
import type { auditFilterKind, auditFilterOption } from "@/shared/audit-log";
import { zonedWallClockToInstant } from "@/shared/time-zone";

export type AuditFilterOption = Infer<typeof auditFilterOption>;

export type AuditFilterKind = Infer<typeof auditFilterKind>;

type FilterSelections = Partial<Record<AuditFilterKind, AuditFilterOption>>;

export type AuditDateRange = { from: string; through: string };

export const EMPTY_AUDIT_DATE_RANGE: AuditDateRange = { from: "", through: "" };

function dateBoundary(date: string, timeZone: string, nextDay = false) {
  if (!date) return undefined;

  const day = new Date(`${date}T00:00:00Z`);

  if (!Number.isFinite(day.getTime())) return undefined;

  if (nextDay) day.setUTCDate(day.getUTCDate() + 1);

  return zonedWallClockToInstant(day.getTime(), timeZone);
}

export function useAuditLogFilters(timeZone: string) {
  const [term, setTerm] = useState<string>();
  const [selected, setSelected] = useState<FilterSelections>({});
  const [range, setRange] = useState(EMPTY_AUDIT_DATE_RANGE);
  const [order, setOrder] = useState<"asc" | "desc">("desc");
  const search = useSearchTermInput(term, setTerm);

  const criteria = {
    actor: selected.actor?.value,
    action: selected.action?.value,
    event: selected.event?.value,
    term,
    from: dateBoundary(range.from, timeZone),
    until: dateBoundary(range.through, timeZone, true),
    order,
  };

  const hasFilters = Object.values(selected).some(Boolean) || Boolean(range.from || range.through);

  return {
    criteria,
    search,
    selected,
    range,
    order,
    setOrder,
    setRange,
    hasFilters,
    select: (kind: AuditFilterKind, option: AuditFilterOption | null) =>
      setSelected((current) => ({ ...current, [kind]: option ?? undefined })),
    clear: () => {
      setSelected({});
      setRange(EMPTY_AUDIT_DATE_RANGE);
    },
  };
}
