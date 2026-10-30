import { compareText } from "@/lib/format";

export function participantSurname(name: string): string {
  const trimmed = name.trim();
  const comma = trimmed.indexOf(",");

  if (comma > 0) return trimmed.slice(0, comma).trim() || trimmed;

  const parts = trimmed.split(/\s+/u);

  return parts.at(-1) || trimmed;
}

export function sortBySurname<T extends { attendeeName: string }>(participants: readonly T[]): T[] {
  return participants.toSorted((a, b) => {
    const bySurname = compareText(
      participantSurname(a.attendeeName),
      participantSurname(b.attendeeName),
    );

    return bySurname === 0 ? compareText(a.attendeeName, b.attendeeName) : bySurname;
  });
}
