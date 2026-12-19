import { Result } from "effect";
import { describe, expect, it } from "vite-plus/test";
import { readCsvFile } from "@/components/csv-import/csv-file-read";
import type { CsvImportError } from "@/components/csv-import/csv-file-read";
import { CsvMalformed } from "@/lib/csv";
import { ParticipantImportLimitExceeded } from "@/features/participants/participant-import";

const PARSED = { headers: ["Name"], rows: [["Ada"]] };

function file() {
  return new File(["Name\nAda"], "people.csv", { type: "text/csv" });
}

describe("readCsvFile", () => {
  it("ignores a stale read before building rows or applying mappings", async () => {
    const first = Promise.withResolvers<Result.Result<typeof PARSED, CsvImportError>>();
    const second = Promise.withResolvers<Result.Result<typeof PARSED, CsvImportError>>();
    let currentRequest = 0;
    const builtHeaders: string[][] = [];
    const appliedHeaders: string[] = [];

    function select(parsed: Promise<Result.Result<typeof PARSED, CsvImportError>>) {
      currentRequest += 1;
      const request = currentRequest;

      return readCsvFile(file(), {
        parse: () => parsed,
        buildRows: (csv) => {
          builtHeaders.push(csv.headers);

          return csv.rows;
        },
        onParsed: (csv) => {
          appliedHeaders.push(csv.headers.join(","));

          return Result.succeed(true);
        },
        isCurrent: () => currentRequest === request,
      });
    }

    const firstRead = select(first.promise);
    const secondRead = select(second.promise);

    second.resolve(
      Result.succeed({ headers: ["Email", "Name"], rows: [["ada@example.com", "Ada"]] }),
    );
    first.resolve(
      Result.succeed({ headers: ["Name", "Email"], rows: [["Ada", "ada@example.com"]] }),
    );

    await expect(secondRead).resolves.toEqual({
      kind: "parsed",
      csv: { headers: ["Email", "Name"], rows: [["ada@example.com", "Ada"]] },
      total: 1,
      mapped: true,
    });
    await expect(firstRead).resolves.toBeUndefined();
    expect(builtHeaders).toEqual([["Email", "Name"]]);
    expect(appliedHeaders).toEqual(["Email,Name"]);
  });

  it("returns the user-facing message from a parse failure", async () => {
    const failure = new CsvMalformed({
      operation: "parseCsvFile",
      reason: "Quotes",
      filename: "people.csv",
      rowNumber: 2,
      message: "CSV parse error on row 2: Quoted field unterminated",
      cause: null,
    });

    const outcome = await readCsvFile<typeof PARSED, string[]>(file(), {
      parse: () => Promise.resolve(Result.fail(failure)),
      buildRows: (csv) => csv.rows,
      isCurrent: () => true,
    });

    expect(outcome).toEqual({
      kind: "failed",
      message: "CSV parse error on row 2: Quoted field unterminated",
    });
  });

  it("returns the user-facing message from a mapping failure", async () => {
    const failure = new ParticipantImportLimitExceeded({
      operation: "checkParticipantImportLimit",
      reason: "RowLimitExceeded",
      limit: 500,
      rowCount: 501,
      message: "Cannot update more than 500 registrations at once",
    });

    const outcome = await readCsvFile(file(), {
      parse: () => Promise.resolve(Result.succeed(PARSED)),
      buildRows: (csv) => csv.rows,
      onParsed: () => Result.fail(failure),
      isCurrent: () => true,
    });

    expect(outcome).toEqual({
      kind: "failed",
      message: "Cannot update more than 500 registrations at once",
    });
  });

  it("propagates a defect thrown while building rows", async () => {
    const defect = new Error("mapping bug");

    await expect(
      readCsvFile(file(), {
        parse: () => Promise.resolve(Result.succeed(PARSED)),
        buildRows: () => {
          throw defect;
        },
        isCurrent: () => true,
      }),
    ).rejects.toBe(defect);
  });
});
