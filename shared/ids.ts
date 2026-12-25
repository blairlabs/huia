import type { Id, TableNames } from "@/convex/_generated/dataModel";

/** Brands a string as a Convex document or stored file `Id<T>` without runtime validation; the server validates it when queried. */
export function asId<T extends TableNames | "_storage">(value: string): Id<T> {
  // SAFETY: Convex IDs are branded strings; the server validates the ID when the query runs.
  // eslint-disable-next-line typescript/no-unsafe-type-assertion -- Convex IDs are branded strings; see above.
  return value as Id<T>;
}
