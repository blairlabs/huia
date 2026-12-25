import { useParams } from "@tanstack/react-router";
import type { Id, TableNames } from "@/convex/_generated/dataModel";
import { asId } from "@/shared/ids";

/** Brands an optional string as `Id<T> | undefined`, preserving `undefined`. */
export function asOptionalId<T extends TableNames>(value: string | undefined): Id<T> | undefined {
  return value === undefined ? undefined : asId<T>(value);
}

/** Brands an uploaded file identifier string as a Convex `Id<"_storage">`. */
export function asStorageId(value: string): Id<"_storage"> {
  // SAFETY: _storage is a system table and not in TableNames; the upload URL minted the id.
  // eslint-disable-next-line typescript/no-unsafe-type-assertion -- _storage is a system table and not in TableNames.
  return value as Id<"_storage">;
}

/** Reads all current TanStack Router route params in non-strict mode, returning potentially `undefined` string values. */
export function useRouteParams(): Record<string, string | undefined> {
  return useParams({ strict: false });
}
