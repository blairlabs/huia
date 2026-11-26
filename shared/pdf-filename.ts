export function eventPdfFilename(eventName: string, suffix: string): string {
  const slug = eventName
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-+|-+$/g, "");

  return slug ? `${slug}-${suffix}.pdf` : `${suffix}.pdf`;
}
