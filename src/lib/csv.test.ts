import Papa from "papaparse";
import { describe, expect, it } from "vite-plus/test";
import { buildCsvTable, csvBlob } from "@/lib/csv";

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

  it("escapes a formula-shaped value that contains a line break", () => {
    expect(buildCsvTable(["Name"], [['=HYPERLINK("https://evil.example","click\nhere")']])).toBe(
      'Name\r\n"\'=HYPERLINK(""https://evil.example"",""click\nhere"")"',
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
