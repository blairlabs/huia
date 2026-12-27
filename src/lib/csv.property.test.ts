import { it } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import Papa from "papaparse";
import { beforeAll, describe, expect, vi } from "vite-plus/test";
import { buildCsvTable, csvBlob, parseCsvFile } from "@/lib/csv";
import { TestFileReader } from "@/lib/csv-test-helper";
import { propertyOptions, typedText } from "@/shared/typed-text-test-helper";

const COLUMNS = ["ID", "First", "Second"];

const rowsOfText = Arbitrary.array(Arbitrary.all([typedText, typedText]), { minLength: 1 });

const RUNS_AS_A_FORMULA = /^[=+\-@\t\r]/;

beforeAll(() => {
  vi.stubGlobal("FileReader", TestFileReader);
});

describe("an exported CSV", () => {
  it.effect.prop(
    "reads back as exactly what was typed",
    [rowsOfText],
    ([rows]) =>
      Effect.promise(async () => {
        const cells = rows.map((row, index) => [`id-${index}`, ...row]);
        const file = new File([csvBlob(buildCsvTable(COLUMNS, cells))], "export.csv");
        const parsed = await parseCsvFile(file);

        expect(parsed).toEqual(
          Result.succeed({ filename: "export.csv", headers: COLUMNS, rows: cells }),
        );
      }),
    propertyOptions(200),
  );

  it.prop(
    "is written with no cell a spreadsheet runs as a formula",
    [rowsOfText],
    ([rows]) => {
      const { data } = Papa.parse<string[]>(buildCsvTable(["First", "Second"], rows));

      expect(data).toHaveLength(rows.length + 1);
      expect(data.flat().filter((cell) => RUNS_AS_A_FORMULA.test(cell))).toEqual([]);
    },
    propertyOptions(200),
  );
});
