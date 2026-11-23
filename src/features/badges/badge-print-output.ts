import { sheetGrid } from "@/shared/badge-geometry";
import { normalizeBadgeExportConfig } from "@/features/badges/export-config";
import { templateToConfig } from "@/features/badges/badge-template-config";
import { DEFAULT_BADGE_CONFIG } from "@/features/badges/badge-types";
import type { BadgeConfig, BadgeParticipant } from "@/features/badges/badge-types";

export type BadgePrintOutput = "print" | "download";

type SavedTemplate = Parameters<typeof templateToConfig>[0] | null;

export function savedBadgeConfig(template: SavedTemplate): BadgeConfig {
  return template ? templateToConfig(template) : DEFAULT_BADGE_CONFIG;
}

export function batchBadgeConfig(template: SavedTemplate): BadgeConfig {
  return normalizeBadgeExportConfig(savedBadgeConfig(template));
}

export function testSheetParticipants(
  config: Pick<BadgeConfig, "paperSize" | "badge">,
  participants: BadgeParticipant[],
): (BadgeParticipant | undefined)[] {
  const { perSheet } = sheetGrid(config);

  if (participants.length > 0) return participants.slice(0, perSheet);

  return Array.from({ length: perSheet }, () => undefined);
}

export function badgesPdfFilename(eventName: string): string {
  const slug = eventName
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-+|-+$/g, "");

  return slug ? `${slug}-badges.pdf` : "badges.pdf";
}
