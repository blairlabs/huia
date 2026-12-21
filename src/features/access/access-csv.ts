import { Effect } from "effect";
import type { Doc } from "@/convex/_generated/dataModel";
import { buildCsvTable } from "@/lib/csv";
import { fetchExportPages } from "@/lib/export-fetch";
import type { ExportFetchRefused, ExportPageFetcher } from "@/lib/export-fetch";
import { membershipRoleLabel } from "@/shared/permissions";

type AccessExportRow = {
  user: Pick<Doc<"users">, "name" | "email">;
  membership: Pick<Doc<"memberships">, "status" | "role"> | null;
};

/**
 * Fetches every Access page through the given query callback and formats the people as a Name,
 * Email, Access CSV table.
 *
 * @returns The CSV text, or fails with `ExportFetchRefused` when Convex refuses a page.
 */
export const fetchAccessCsv = Effect.fnUntraced(function* (
  fetchPage: ExportPageFetcher<AccessExportRow>,
): Effect.fn.Return<string, ExportFetchRefused> {
  const people: AccessExportRow[] = [];

  yield* fetchExportPages(fetchPage, 500, (page) => people.push(...page));

  return buildCsvTable(
    ["Name", "Email", "Access"],
    people.map(({ user, membership }) => [
      user.name || user.email,
      user.email,
      membership?.status === "active" ? membershipRoleLabel(membership.role) : "No access",
    ]),
  );
});
