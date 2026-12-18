import { useState } from "react";
import type { Infer } from "convex/values";
import { useSearchTermInput } from "@/hooks/use-search-term-input";
import type { auditFilterKind, auditFilterOption } from "@/shared/audit-log";
import { zonedWallClockToInstant } from "@/shared/time-zone";

/** One Audit log filter option pairing the query value with its display label. */
export type AuditFilterOption = Infer<typeof auditFilterOption>;

/** Facet an Audit log filter narrows: person, action or Event. */
export type AuditFilterKind = Infer<typeof auditFilterKind>;

type FilterSelections = Partial<Record<AuditFilterKind, AuditFilterOption>>;

/** Local calendar date inputs bounding an Audit log filter. */
export type AuditDateRange = { from: string; through: string };

/** Audit date range with both bounds unset. */
export const EMPTY_AUDIT_DATE_RANGE: AuditDateRange = { from: "", through: "" };

function dateBoundary(date: string, timeZone: string, nextDay = false) {
  if (!date) return undefined;

  const day = new Date(`${date}T00:00:00Z`);

  if (!Number.isFinite(day.getTime())) return undefined;

  if (nextDay) day.setUTCDate(day.getUTCDate() + 1);

  return zonedWallClockToInstant(day.getTime(), timeZone);
}

/** Manages Audit log search, facet and date-range filter state, converting date bounds in the given time zone to instants for query criteria and defaulting to newest first. */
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
