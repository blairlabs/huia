import Papa from "papaparse";
import { Result } from "effect";
import { ConvexError } from "convex/values";
import { expect, test } from "vite-plus/test";
import { fetchAccessCsv } from "@/features/access/access-csv";
import { ExportFetchRefused } from "@/lib/export-fetch";
import { runClientEffect } from "@/lib/run-client-effect";

function membershipForIndex(index: number) {
  if (index === 0) return { status: "active" as const, role: "admin" as const };

  if (index === 1) return { status: "active" as const, role: "helper" as const };

  if (index === 2) return { status: "inactive" as const, role: "helper" as const };

  return null;
}

test("access CSV round trips every person across a 500-row export boundary", async () => {
  const exported = await runClientEffect(
    fetchAccessCsv(({ cursor, numItems }) => {
      const start = Number(cursor ?? 0);
      const end = Math.min(start + numItems, 501);

      return Promise.resolve({
        page: Array.from({ length: end - start }, (_, i) => {
          const index = start + i;

          return {
            user: { name: `Person ${index}`, email: `person-${index}@example.test` },
            membership: membershipForIndex(index),
          };
        }),
        continueCursor: String(end),
        isDone: end === 501,
      });
    }),
  );

  if (Result.isFailure(exported)) throw new TypeError("Expected the export to succeed");

  const parsed = Papa.parse<string[]>(exported.success);

  expect(parsed.errors).toEqual([]);
  expect(parsed.data[0]).toEqual(["Name", "Email", "Access"]);
  expect(parsed.data).toHaveLength(502);
  expect(new Set(parsed.data.slice(1).map((row) => row[1])).size).toBe(501);
  expect(parsed.data.slice(1).every((row) => row.length === 3)).toBe(true);
  expect(parsed.data[1]).toEqual(["Person 0", "person-0@example.test", "Admin"]);
  expect(parsed.data[2]).toEqual(["Person 1", "person-1@example.test", "Helper"]);
  expect(parsed.data[3]).toEqual(["Person 2", "person-2@example.test", "No access"]);
  expect(parsed.data[501]).toEqual(["Person 500", "person-500@example.test", "No access"]);
});

test("a refused page fails the export with the refusal", async () => {
  const refusal = new ConvexError("You no longer have access");

  const exported = await runClientEffect(fetchAccessCsv(() => Promise.reject(refusal)));

  expect(Result.isFailure(exported) && exported.failure).toBeInstanceOf(ExportFetchRefused);
  expect(Result.isFailure(exported) && exported.failure.cause).toBe(refusal);
});
