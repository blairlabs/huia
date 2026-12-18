import { sheetGrid } from "@/shared/badge-geometry";
import { eventPdfFilename } from "@/shared/pdf-filename";
import { normalizeBadgeExportConfig } from "@/features/badges/export-config";
import { templateToConfig } from "@/features/badges/badge-template-config";
import { DEFAULT_BADGE_CONFIG } from "@/features/badges/badge-types";
import type { BadgeConfig, BadgeParticipant } from "@/features/badges/badge-types";

/**
 * Whether a badge batch is sent to the printer or downloaded as a PDF.
 */
export type BadgePrintOutput = "print" | "download";

type SavedTemplate = Parameters<typeof templateToConfig>[0] | null;

/**
 * Converts a saved Badge Template to its badge config, falling back to the default template when none is saved.
 */
export function savedBadgeConfig(template: SavedTemplate): BadgeConfig {
  return template ? templateToConfig(template) : DEFAULT_BADGE_CONFIG;
}

/**
 * Returns the normalized export config for a badge batch, using the default template when none is saved.
 */
export function batchBadgeConfig(template: SavedTemplate): BadgeConfig {
  return normalizeBadgeExportConfig(savedBadgeConfig(template));
}

/**
 * Returns up to one sheet of participants for a test print, or a full sheet of undefined slots when no participants are supplied.
 */
export function testSheetParticipants(
  config: Pick<BadgeConfig, "paperSize" | "badge">,
  participants: BadgeParticipant[],
): (BadgeParticipant | undefined)[] {
  const { perSheet } = sheetGrid(config);

  if (participants.length > 0) return participants.slice(0, perSheet);

  return Array.from({ length: perSheet }, () => undefined);
}

/**
 * Returns the PDF download filename for an Event badge print, falling back to a generic badges filename when the Event name has no usable characters.
 */
export function badgesPdfFilename(eventName: string): string {
  return eventPdfFilename(eventName, "badges");
}
