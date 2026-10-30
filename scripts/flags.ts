/// <reference types="node" />
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUTPUT_DIR = path.join(ROOT, "public/flags");
const MODULE_PATH = path.join(ROOT, "shared/countries.ts");
const EXCLUDED_CODES = new Set(["AN", "EU"]);

const NAME_OVERRIDES = new Map(
  Object.entries({
    BO: "Bolivia",
    CD: "Democratic Republic of the Congo",
    CG: "Republic of the Congo",
    CZ: "Czechia",
    FK: "Falkland Islands",
    FM: "Micronesia",
    IR: "Iran",
    KP: "North Korea",
    KR: "South Korea",
    LA: "Laos",
    MD: "Moldova",
    MK: "North Macedonia",
    PS: "Palestine",
    RU: "Russia",
    SX: "Sint Maarten",
    SY: "Syria",
    SZ: "Eswatini",
    TW: "Taiwan",
    TZ: "Tanzania",
    VA: "Vatican City",
    VE: "Venezuela",
    VG: "British Virgin Islands",
    VI: "US Virgin Islands",
    VN: "Vietnam",
  }),
);

function pngSize(file: string) {
  const header = readFileSync(file).subarray(16, 24);

  return { width: header.readUInt32BE(0), height: header.readUInt32BE(4) };
}

const packageDir = process.argv[2];

if (!packageDir) {
  console.error("Usage: node scripts/flags.ts <extracted svg-country-flags package directory>");
  process.exit(1);
}

const names: Record<string, string> = JSON.parse(
  readFileSync(path.join(packageDir, "countries.json"), "utf8"),
);

rmSync(OUTPUT_DIR, { recursive: true, force: true });

mkdirSync(OUTPUT_DIR, { recursive: true });

const countries = Object.entries(names)
  .filter(([code]) => /^[A-Z]{2}$/u.test(code) && !EXCLUDED_CODES.has(code))
  .map(([code, name]) => {
    const source = path.join(packageDir, "png1000px", `${code.toLowerCase()}.png`);
    copyFileSync(source, path.join(OUTPUT_DIR, `${code.toLowerCase()}.png`));
    const { width, height } = pngSize(source);

    return { code, name: NAME_OVERRIDES.get(code) ?? name, aspectRatio: width / height };
  })
  .toSorted((a, b) => a.name.localeCompare(b.name, "en"));

const entries = countries
  .map(
    ({ code, name, aspectRatio }) =>
      `  { code: ${JSON.stringify(code)}, name: ${JSON.stringify(name)}, aspectRatio: ${Number(aspectRatio.toFixed(4))} },`,
  )
  .join("\n");

writeFileSync(
  MODULE_PATH,
  `export type Country = { code: string; name: string; aspectRatio: number };

export const COUNTRIES: readonly Country[] = [
${entries}
];
`,
);

console.log(`Wrote ${countries.length} flags to ${path.relative(ROOT, OUTPUT_DIR)}`);
