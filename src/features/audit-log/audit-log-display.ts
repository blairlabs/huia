import type { Doc } from "@/convex/_generated/dataModel";

type AuditCaptionEntry = Pick<Doc<"auditLog">, "paginatedTargets" | "targets" | "eventName">;

function auditTargetLabel(entry: Pick<AuditCaptionEntry, "paginatedTargets" | "targets">) {
  if (entry.paginatedTargets) return "Bulk action";

  if (entry.targets.length > 1) return `${entry.targets.length} records`;

  return entry.targets[0]?.label;
}

/** Returns the entry's Event name for display, or `undefined` when it is absent or already shown as the target label. */
export function auditEntryEventName(entry: AuditCaptionEntry): string | undefined {
  if (!entry.eventName) return undefined;

  return entry.eventName === auditTargetLabel(entry) ? undefined : entry.eventName;
}

/** Builds the action caption from the target label and Event name, joining both with a middle dot and omitting duplicates. */
export function auditActionCaption(entry: AuditCaptionEntry): string | undefined {
  const target = auditTargetLabel(entry);
  const eventName = auditEntryEventName(entry);

  if (target && eventName) return `${target} · ${eventName}`;

  return target ?? eventName;
}

/** Formats the AI assistant name a change was made through as a `via` label. */
export function auditViaLabel(via: NonNullable<Doc<"auditLog">["via"]>): string {
  return `via ${via.clientName}`;
}
