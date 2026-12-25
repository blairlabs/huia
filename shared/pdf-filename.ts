/** Lowercases `name` and joins its runs of ASCII letters and digits with hyphens, giving `""` when none remain. */
export function filenameSlug(name: string): string {
  return name
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-+|-+$/g, "");
}

/** Builds a PDF filename from the Event name and a caller-supplied suffix, using only the suffix if the name yields no slug. */
export function eventPdfFilename(eventName: string, suffix: string): string {
  const slug = filenameSlug(eventName);

  return slug ? `${slug}-${suffix}.pdf` : `${suffix}.pdf`;
}
