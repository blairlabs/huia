/** Return `true` when `requested` is an exact permutation of the unique items in `current` with no duplicates, omissions, or extras. */
export function isReorderOf<T>(requested: readonly T[], current: Iterable<T>): boolean {
  const currentIds = new Set(current);

  return (
    requested.length === currentIds.size &&
    new Set(requested).size === requested.length &&
    requested.every((id) => currentIds.has(id))
  );
}

/** Validate that `requested` is an exact permutation of `current`, returning `null` if valid or a descriptive mismatch message naming missing, unexpected, and repeated items. */
export function reorderMismatchMessage(
  argName: string,
  items: string,
  requested: readonly string[],
  current: readonly string[],
): string | null {
  if (isReorderOf(requested, current)) return null;

  const currentIds = new Set(current);
  const requestedIds = new Set<string>();
  const repeatedIds = new Set<string>();

  for (const id of requested) {
    if (requestedIds.has(id)) repeatedIds.add(id);
    requestedIds.add(id);
  }

  const missing = current.filter((id) => !requestedIds.has(id));
  const unexpected = [...requestedIds].filter((id) => !currentIds.has(id));
  const repeated = [...repeatedIds];

  const problems = [
    missing.length > 0 ? `missing [${missing.join(", ")}]` : null,
    unexpected.length > 0 ? `unexpected [${unexpected.join(", ")}]` : null,
    repeated.length > 0 ? `repeated [${repeated.join(", ")}]` : null,
  ].filter((problem) => problem !== null);

  return `${argName} must list every ${items} once: ${problems.join("; ")}`;
}
