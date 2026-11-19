import Papa from "papaparse";
import { expect, test } from "vite-plus/test";
import { fetchAccessCsv } from "@/features/access/access-csv";

test("access CSV round trips every person across a 500-row export boundary", async () => {
  const csv = await fetchAccessCsv(({ cursor, numItems }) => {
    const start = Number(cursor ?? 0);
    const end = Math.min(start + numItems, 501);

    return Promise.resolve({
      page: Array.from({ length: end - start }, (_, i) => ({
        user: { name: `Person ${start + i}`, email: `person-${start + i}@example.test` },
        membership: null,
      })),
      continueCursor: String(end),
      isDone: end === 501,
    });
  });

  const parsed = Papa.parse<string[]>(csv);

  expect(parsed.errors).toEqual([]);
  expect(parsed.data[0]).toEqual(["Name", "Email", "Access"]);
  expect(parsed.data).toHaveLength(502);
  expect(new Set(parsed.data.slice(1).map((row) => row[1])).size).toBe(501);
  expect(parsed.data.slice(1).every((row) => row.length === 3)).toBe(true);
  expect(parsed.data[501]).toEqual(["Person 500", "person-500@example.test", "No access"]);
});
