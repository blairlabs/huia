import { Result } from "effect";
import Papa from "papaparse";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import {
  buildCsv,
  buildCsvTable,
  csvBlob,
  CsvHeaderMissing,
  CsvMalformed,
  CsvUnreadable,
  parseCsvFile,
} from "@/lib/csv";
import { TestFileReader } from "@/lib/csv-test-helper";
import { shouldNeverHappen } from "@/shared/defects";

describe("buildCsvTable", () => {
  it("puts the headers above the rows", () => {
    expect(
      buildCsvTable(
        ["Name", "Email"],
        [
          ["Ada", "ada@example.com"],
          ["Grace", "grace@example.com"],
        ],
      ),
    ).toBe("Name,Email\r\nAda,ada@example.com\r\nGrace,grace@example.com");
  });

  it("repeats the headers only in the first chunk", () => {
    expect(buildCsvTable(["Name"], [["Ada"]], { includeHeader: false })).toBe("Ada");
  });

  it("keeps a header-only file for an empty table", () => {
    expect(buildCsvTable(["Name", "Email"], [])).toBe("Name,Email");
    expect(buildCsvTable(["Name", "Email"], [], { includeHeader: false })).toBe("");
  });

  it("escapes values a spreadsheet would run as a formula", () => {
    expect(buildCsvTable(["Name"], [['=HYPERLINK("https://example.com")']])).toBe(
      'Name\r\n"\'=HYPERLINK(""https://example.com"")"',
    );
  });

  it.each(["=1+1", "+1", "-1", "@SUM(A1)", "\tcmd", "\rcmd", "=a\nb", "@a\r\nb"])(
    "prefixes an apostrophe when a value starts with %j",
    (value) => {
      const [, row] = Papa.parse<string[]>(buildCsvTable(["Name"], [[value]])).data;

      expect(row?.[0]).toBe(`'${value}`);
    },
  );

  it("leaves a value alone when only a later character is a trigger", () => {
    expect(buildCsvTable(["Name"], [["a=b"]])).toBe("Name\r\na=b");
  });
});

describe("csvBlob", () => {
  it("starts with one UTF-8 byte order mark so Excel reads macrons", async () => {
    const bytes = new Uint8Array(await csvBlob("Name\r\nMāori").arrayBuffer());
    const expected = new TextEncoder().encode("\uFEFFName\r\nMāori");

    expect(bytes).toEqual(expected);
  });
});

class UnreadableFile extends File {
  override text(): Promise<string> {
    return Promise.reject(new Error("disk unavailable"));
  }

  override slice(): Blob {
    return this;
  }
}

function csvFile(text: string, name = "people.csv") {
  return new File([text], name, { type: "text/csv" });
}

function failureOf<A, E>(result: Result.Result<A, E>) {
  return Result.match(result, {
    onSuccess: () => shouldNeverHappen("Expected a failure result"),
    onFailure: (failure) => failure,
  });
}

describe("parseCsvFile", () => {
  beforeEach(() => {
    vi.stubGlobal("FileReader", TestFileReader);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns the trimmed header and non-empty rows", async () => {
    const result = await parseCsvFile(csvFile("Name,Email\nAda,ada@example.com\n\n"));

    expect(result).toEqual(
      Result.succeed({
        filename: "people.csv",
        headers: ["Name", "Email"],
        rows: [["Ada", "ada@example.com"]],
      }),
    );
  });

  it("reads back the cells buildCsv wrote", async () => {
    const rows = [
      ["=1+1", "+1 guest", "-", "@ada", "\tcmd", "\rcmd"],
      ["- milk\n- eggs", " -1", "'quoted'", "a=b", "'", ""],
    ];

    const result = await parseCsvFile(csvFile(buildCsv([["A", "B", "C", "D", "E", "F"], ...rows])));

    expect(result).toMatchObject(Result.succeed({ rows }));
  });

  it("returns a one-column file whose delimiter PapaParse cannot detect", async () => {
    const result = await parseCsvFile(csvFile("Name\nAda\nGrace\n"));

    expect(result).toEqual(
      Result.succeed({
        filename: "people.csv",
        headers: ["Name"],
        rows: [["Ada"], ["Grace"]],
      }),
    );
  });

  it("rejects a file whose short rows hid the delimiter instead of reading the missing cells as blank", async () => {
    const failure = failureOf(
      await parseCsvFile(csvFile("Registration ID,Dietary requirements\nr1,Vegetarian\nr2\n")),
    );

    expect(failure).toBeInstanceOf(CsvMalformed);
    expect(failure.cause).toMatchObject({ code: "UndetectableDelimiter" });
  });

  it("returns a CsvMalformed failure with the row and reason for malformed rows", async () => {
    const failure = failureOf(await parseCsvFile(csvFile('Name,Email\nAda,"a@example.com')));

    expect(failure).toBeInstanceOf(CsvMalformed);
    expect(failure._tag).toBe("CsvMalformed");
    expect(failure).toMatchObject({
      operation: "parseCsvFile",
      filename: "people.csv",
      rowNumber: 2,
      reason: "MissingQuotes",
      message: "CSV is malformed: PapaParse MissingQuotes on row 2: Quoted field unterminated",
      cause: { code: "MissingQuotes" },
    });
  });

  it("returns a CsvUnreadable failure with the cause when the file cannot be read", async () => {
    const failure = failureOf(await parseCsvFile(new UnreadableFile(["Name,Email"], "locked.csv")));

    expect(failure).toBeInstanceOf(CsvUnreadable);
    expect(failure._tag).toBe("CsvUnreadable");
    expect(failure).toMatchObject({
      operation: "parseCsvFile",
      reason: "ReadFailed",
      filename: "locked.csv",
      message: "PapaParse could not read the CSV file",
      cause: expect.any(Error),
    });
  });

  it.each(["", "  \n\t\n"])(
    "returns a CsvHeaderMissing failure for the empty file %j",
    async (text) => {
      const failure = failureOf(await parseCsvFile(csvFile(text, "empty.csv")));

      expect(failure).toBeInstanceOf(CsvHeaderMissing);
      expect(failure).toMatchObject({
        operation: "parseCsvFile",
        reason: "MissingHeader",
        filename: "empty.csv",
        message: "CSV has no header names in its first row",
      });
    },
  );

  it("rejects with a defect thrown while handling the parsed rows", async () => {
    const defect = new Error("name unavailable");

    class NamelessFile extends File {
      override get name(): string {
        throw defect;
      }
    }

    await expect(parseCsvFile(new NamelessFile(["Name\nAda"], "people.csv"))).rejects.toBe(defect);
  });

  it("rejects with a defect thrown while handling a failed read", async () => {
    const defect = new Error("name unavailable");

    class NamelessUnreadableFile extends UnreadableFile {
      override get name(): string {
        throw defect;
      }
    }

    await expect(
      parseCsvFile(new NamelessUnreadableFile(["Name\nAda"], "locked.csv")),
    ).rejects.toBe(defect);
  });

  it("returns a CsvMalformed failure when the only row is an unterminated quote", async () => {
    const failure = failureOf(await parseCsvFile(csvFile('"\n')));

    expect(failure).toBeInstanceOf(CsvMalformed);
    expect(failure).toMatchObject({
      reason: "MissingQuotes",
      rowNumber: 1,
      message: "CSV is malformed: PapaParse MissingQuotes on row 1: Quoted field unterminated",
    });
  });
});
