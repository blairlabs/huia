/** Single-segment app routes that must never be used as an organisation slug. */
export const RESERVED_SLUGS = new Set([
  "home",
  "legal",
  "login",
  "signup",
  "auth",
  "dashboard",
  "t",
  "api",
]);

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export function isReservedSlug(slug: string): boolean {
  return RESERVED_SLUGS.has(slug);
}
