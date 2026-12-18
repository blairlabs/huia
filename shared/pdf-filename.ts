/** Builds a PDF filename from the Event name and a caller-supplied suffix, using only the suffix if the name yields no slug. */
export function eventPdfFilename(eventName: string, suffix: string): string {
  const slug = eventName
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-+|-+$/g, "");

  return slug ? `${slug}-${suffix}.pdf` : `${suffix}.pdf`;
}
