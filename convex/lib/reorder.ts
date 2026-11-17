export function isReorderOf<T>(requested: readonly T[], current: Iterable<T>): boolean {
  const currentIds = new Set(current);

  return (
    requested.length === currentIds.size &&
    new Set(requested).size === requested.length &&
    requested.every((id) => currentIds.has(id))
  );
}
