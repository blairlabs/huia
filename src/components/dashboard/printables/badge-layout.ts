import type { BadgeLine, BadgeLinePosition, BadgeParticipant } from "./types";

export const LINE_SIZE_PT: Record<BadgeLine["size"], number> = {
  xs: 7,
  sm: 8.5,
  md: 11,
  lg: 16,
  xl: 24,
};

// fallow-ignore-next-line complexity
function variableValue(key: string, participant: BadgeParticipant): string {
  if (key === "name") return participant.name;
  if (key === "email") return participant.email ?? "";
  return participant.answersByKey[key] ?? "";
}

// Without a participant (the live preview) the raw template text is rendered
// directly, so the design shows its variables rather than any attendee's data.
export function resolveBadgeLine(
  template: string,
  participant: BadgeParticipant | undefined,
): string {
  if (!participant) return template;
  return template.replace(/\{\{\s*([a-zA-Z0-9_-]+)\s*\}\}/g, (_, key: string) =>
    variableValue(key, participant),
  );
}

export function fitLineFontSize(text: string, baseSize: number, widthPt: number): number {
  const usableWidth = widthPt - 28;
  const estimated = usableWidth / (Math.max(text.length, 1) * 0.54);
  return Math.max(6, Math.min(baseSize, estimated));
}

export function linesForPosition(lines: BadgeLine[], position: BadgeLinePosition): BadgeLine[] {
  return lines.filter((line) => line.position === position).sort((a, b) => a.order - b.order);
}
