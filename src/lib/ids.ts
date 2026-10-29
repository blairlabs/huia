import { useParams } from "@tanstack/react-router";
import type { Id, TableNames } from "@/convex/_generated/dataModel";

export function asId<T extends TableNames>(value: string): Id<T> {
  // SAFETY: Convex IDs are branded strings; the server validates the ID when the query runs.
  // eslint-disable-next-line typescript/no-unsafe-type-assertion -- Convex IDs are branded strings; see above.
  return value as Id<T>;
}

export function asOptionalId<T extends TableNames>(value: string | undefined): Id<T> | undefined {
  return value === undefined ? undefined : asId<T>(value);
}

export function asStorageId(value: string): Id<"_storage"> {
  // SAFETY: _storage is a system table and not in TableNames; the upload URL minted the id.
  // eslint-disable-next-line typescript/no-unsafe-type-assertion -- _storage is a system table and not in TableNames.
  return value as Id<"_storage">;
}

export function useRouteParams(): Record<string, string | undefined> {
  return useParams({ strict: false });
}
