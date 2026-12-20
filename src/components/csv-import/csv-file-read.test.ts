import { Result } from "effect";
import { describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import { readCsvFile } from "@/components/csv-import/csv-file-read";
import type { CsvImportError } from "@/components/csv-import/csv-file-read";
import { CsvMalformed, parseCsvFile } from "@/lib/csv";
import type { CsvMalformedReason } from "@/lib/csv";
import { TestFileReader } from "@/lib/csv-test-helper";
import { WaitlistCsvColumnsMissing } from "@/features/waitlist/waitlist-csv";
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

  it.each<{ reason: CsvMalformedReason; message: string }>([
    {
      reason: "MissingQuotes",
      message: "CSV has an unclosed quote on row 2. Fix the file, then choose it again.",
    },
    {
      reason: "InvalidQuotes",
      message:
        "CSV has a misplaced quote on row 2. Check that the field has a closing quote and double any quotes that are part of its value, then choose the file again.",
    },
    {
      reason: "Delimiter",
      message:
        "The CSV column separator could not be detected. Fix the file, then choose it again.",
    },
    {
      reason: "FieldMismatch",
      message:
        "CSV row 2 has a different number of columns from the header. Fix the file, then choose it again.",
    },
  ])(
    "shows copy for a $reason parse failure, not PapaParse's text",
    async ({ reason, message }) => {
      const failure = new CsvMalformed({
        operation: "parseCsvFile",
        reason,
        filename: "people.csv",
        rowNumber: 2,
        message: "PapaParse diagnostic on row 2: Quoted field unterminated",
        cause: null,
      });

      const outcome = await readCsvFile<typeof PARSED, string[]>(file(), {
        parse: () => Promise.resolve(Result.fail(failure)),
        buildRows: (csv) => csv.rows,
        isCurrent: () => true,
      });

      expect(outcome).toEqual({ kind: "failed", message });
    },
  );

  it.each([
    { case: "alone", text: 'Name,Email\n"Ada" Lovelace",ada@example.com' },
    {
      case: "followed by a MissingQuotes error on the same row",
      text: 'Name,Email\n"Ada" Lovelace,ada@example.com\nBob,bob@example.com',
    },
  ])("tells the person to close the field and double its quotes ($case)", async ({ text }) => {
    vi.stubGlobal("FileReader", TestFileReader);
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });

    const outcome = await readCsvFile(new File([text], "people.csv", { type: "text/csv" }), {
      parse: parseCsvFile,
      buildRows: (csv) => csv.rows,
      isCurrent: () => true,
    });

    expect(outcome).toEqual({
      kind: "failed",
      message:
        "CSV has a misplaced quote on row 2. Check that the field has a closing quote and double any quotes that are part of its value, then choose the file again.",
    });
  });

  it("names only the Waitlist column that is missing", async () => {
    const failure = new WaitlistCsvColumnsMissing({
      operation: "parseWaitlistCsv",
      reason: "MissingColumns",
      filename: "waitlist.csv",
      missingColumns: ["Email"],
      message: "Waitlist CSV is missing columns: Email",
    });

    const outcome = await readCsvFile<typeof PARSED, string[]>(file(), {
      parse: () => Promise.resolve(Result.fail(failure)),
      buildRows: (csv) => csv.rows,
      isCurrent: () => true,
    });

    expect(outcome).toEqual({
      kind: "failed",
      message: "CSV must include an Email column. Add it and choose the file again.",
    });
  });

  it("shows copy for a mapping failure, not its diagnostic", async () => {
    const failure = new ParticipantImportLimitExceeded({
      operation: "checkParticipantImportLimit",
      reason: "RowLimitExceeded",
      limit: 500,
      rowCount: 501,
      message: "Update by Registration ID has 501 rows, over the 500-row limit",
    });

    const outcome = await readCsvFile(file(), {
      parse: () => Promise.resolve(Result.succeed(PARSED)),
      buildRows: (csv) => csv.rows,
      onParsed: () => Result.fail(failure),
      isCurrent: () => true,
    });

    expect(outcome).toEqual({
      kind: "failed",
      message:
        "Cannot update more than 500 registrations at once. Split the file into files of 500 rows or fewer.",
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
