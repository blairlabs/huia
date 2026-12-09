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

export const SLUG_MAX_LENGTH = 60;

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-+|-+$/g, "")
    .slice(0, SLUG_MAX_LENGTH);
}

export function isReservedSlug(slug: string): boolean {
  return RESERVED_SLUGS.has(slug);
}

export function normalizeSlug(base: string, fallback: string): string {
  return slugify(base) || fallback;
}

export async function uniqueSlug(
  base: string,
  fallback: string,
  findBySlug: (slug: string) => Promise<{ _id: string } | null>,
  excludeId?: string,
): Promise<string> {
  let candidate = normalizeSlug(base, fallback);

  if (isReservedSlug(candidate)) candidate = `${candidate}-${fallback}`;
  const root = candidate;
  let suffix = 1;

  while (true) {
    const existing = await findBySlug(candidate);

    if (!existing || existing._id === excludeId) return candidate;
    suffix += 1;
    candidate = suffixedSlug(root, suffix);
  }
}

function suffixedSlug(root: string, suffix: number): string {
  const ending = `-${suffix}`;

  return `${root.slice(0, SLUG_MAX_LENGTH - ending.length).replace(/-+$/, "")}${ending}`;
}
