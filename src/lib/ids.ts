import { useParams } from "@tanstack/react-router";
import type { Id, TableNames } from "@/convex/_generated/dataModel";

/**
 * Route params arrive as plain strings; Convex IDs are branded strings. The
 * server validates the ID when the query runs, so this is the one place the UI
 * narrows a route value.
 */
export function asId<T extends TableNames>(value: string): Id<T> {
  // eslint-disable-next-line typescript/no-unsafe-type-assertion -- Convex IDs are branded strings; see the comment above.
  return value as Id<T>;
}

export function asOptionalId<T extends TableNames>(value: string | undefined): Id<T> | undefined {
  return value === undefined ? undefined : asId<T>(value);
}

/** Storage ids are system-table ids, so they are not part of TableNames. */
export function asStorageId(value: string): Id<"_storage"> {
  // eslint-disable-next-line typescript/no-unsafe-type-assertion -- _storage is a system table and not in TableNames.
  return value as Id<"_storage">;
}

/** The current route's params. The route that renders the component owns their shape. */
export function useRouteParams(): Record<string, string | undefined> {
  return useParams({ strict: false });
}
