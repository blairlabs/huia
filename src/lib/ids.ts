import { useParams } from "@tanstack/react-router";
import type { Id, TableNames } from "@/convex/_generated/dataModel";
import { asId } from "@/shared/ids";

/** Brands an optional string as `Id<T> | undefined`, preserving `undefined`. */
export function asOptionalId<T extends TableNames>(value: string | undefined): Id<T> | undefined {
  return value === undefined ? undefined : asId<T>(value);
}

/** Reads all current TanStack Router route params in non-strict mode, returning potentially `undefined` string values. */
export function useRouteParams(): Record<string, string | undefined> {
  return useParams({ strict: false });
}
