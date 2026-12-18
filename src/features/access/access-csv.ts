import type { PaginationOptions, PaginationResult } from "convex/server";
import type { Doc } from "@/convex/_generated/dataModel";
import { buildCsvTable } from "@/lib/csv";
import { membershipRoleLabel } from "@/shared/permissions";

type AccessExportPage = PaginationResult<{
  user: Pick<Doc<"users">, "name" | "email">;
  membership: Pick<Doc<"memberships">, "status" | "role"> | null;
}>;

/** Fetches every Access page through the given query callback and formats the people as a Name, Email, Access CSV table. */
export async function fetchAccessCsv(
  fetchPage: (options: Pick<PaginationOptions, "cursor" | "numItems">) => Promise<AccessExportPage>,
): Promise<string> {
  const people: AccessExportPage["page"] = [];
  let cursor: string | null = null;
  let done = false;

  while (!done) {
    const result = await fetchPage({ numItems: 500, cursor });
    people.push(...result.page);
    cursor = result.continueCursor;
    done = result.isDone;
  }

  return buildCsvTable(
    ["Name", "Email", "Access"],
    people.map(({ user, membership }) => [
      user.name || user.email,
      user.email,
      membership?.status === "active" ? membershipRoleLabel(membership.role) : "No access",
    ]),
  );
}
