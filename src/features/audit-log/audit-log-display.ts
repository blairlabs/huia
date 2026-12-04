import type { Doc } from "@/convex/_generated/dataModel";

type AuditCaptionEntry = Pick<Doc<"auditLog">, "paginatedTargets" | "targets" | "eventName">;

function auditTargetLabel(entry: Pick<AuditCaptionEntry, "paginatedTargets" | "targets">) {
  if (entry.paginatedTargets) return "Bulk action";

  if (entry.targets.length > 1) return `${entry.targets.length} records`;

  return entry.targets[0]?.label;
}

export function auditEntryEventName(entry: AuditCaptionEntry): string | undefined {
  if (!entry.eventName) return undefined;

  return entry.eventName === auditTargetLabel(entry) ? undefined : entry.eventName;
}

export function auditActionCaption(entry: AuditCaptionEntry): string | undefined {
  const target = auditTargetLabel(entry);
  const eventName = auditEntryEventName(entry);

  if (target && eventName) return `${target} · ${eventName}`;

  return target ?? eventName;
}

export function auditViaLabel(via: NonNullable<Doc<"auditLog">["via"]>): string {
  return `via ${via.clientName}`;
}
