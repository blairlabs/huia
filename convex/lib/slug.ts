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
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-+|-+$/g, "")
    .slice(0, 60);
}

export function isReservedSlug(slug: string): boolean {
  return RESERVED_SLUGS.has(slug);
}

/**
 * Derive a unique slug from `base`, appending numeric suffixes until
 * `findBySlug` reports no conflict (ignoring `excludeId`, the row being
 * updated). `fallback` is used both when the slug would be empty and to
 * disambiguate reserved slugs.
 */
export async function uniqueSlug(
  base: string,
  fallback: string,
  findBySlug: (slug: string) => Promise<{ _id: string } | null>,
  excludeId?: string,
): Promise<string> {
  let candidate = slugify(base) || fallback;

  if (isReservedSlug(candidate)) candidate = `${candidate}-${fallback}`;
  const root = candidate;
  let suffix = 1;

  while (true) {
    const existing = await findBySlug(candidate);

    if (!existing || existing._id === excludeId) return candidate;
    suffix += 1;
    candidate = `${root}-${suffix}`;
  }
}
