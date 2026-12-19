import { Result } from "effect";
import { expect, test } from "vite-plus/test";
import { LicenseReportError, licenseProblems, parseLicenseReport } from "./licenses.ts";
import type { LicenseGroups } from "./licenses.ts";

function groupsOf(...licenses: string[]): LicenseGroups {
  return Object.fromEntries(
    licenses.map((license) => [license, [{ name: "example", versions: ["1.0.0"] }]]),
  );
}

test("permissive, weak copyleft and AGPL-3.0-compatible copyleft licences pass", () => {
  const groups = groupsOf(
    "MIT",
    "Apache-2.0",
    "MPL-2.0",
    "LGPL-3.0-or-later",
    "OFL-1.1",
    "GPL-3.0-only",
    "GPL-2.0-or-later",
    "AGPL-3.0-or-later",
  );

  expect(licenseProblems(groups)).toEqual([]);
});

test("AGPL-3.0-incompatible, source-available and unknown licences are reported with their packages", () => {
  const groups = groupsOf("GPL-2.0-only", "GPL-2.0", "SSPL-1.0", "Unknown", "UNLICENSED");

  expect(licenseProblems(groups).map((problem) => problem.license)).toEqual([
    "GPL-2.0-only",
    "GPL-2.0",
    "SSPL-1.0",
    "Unknown",
    "UNLICENSED",
  ]);
  expect(licenseProblems(groupsOf("GPL-2.0-only"))[0]?.packages).toEqual(["example@1.0.0"]);
});

test("an OR expression passes when one alternative is allowed", () => {
  expect(licenseProblems(groupsOf("(MIT OR GPL-2.0-only)"))).toEqual([]);
  expect(licenseProblems(groupsOf("(GPL-2.0-only OR SSPL-1.0)"))).toHaveLength(1);
});

test("an AND expression fails when any term is denied", () => {
  expect(licenseProblems(groupsOf("MIT AND GPL-2.0-only"))).toHaveLength(1);
});

test("a pnpm licenses report is parsed into groups", () => {
  const report = { MIT: [{ name: "left-pad", versions: ["1.3.0"] }] };

  expect(parseLicenseReport(JSON.stringify(report))).toEqual(Result.succeed(report));
});

test("a pnpm licenses report that is not JSON is reported", () => {
  const failure = Result.getOrThrow(Result.flip(parseLicenseReport("ERR_PNPM")));

  expect(failure).toBeInstanceOf(LicenseReportError);
  expect(failure).toMatchObject({ operation: "parseLicenseReport", reason: "InvalidJson" });
});

test("a pnpm licenses report with the wrong shape is reported", () => {
  const failure = Result.getOrThrow(Result.flip(parseLicenseReport(JSON.stringify({ MIT: "x" }))));

  expect(failure).toBeInstanceOf(LicenseReportError);
  expect(failure).toMatchObject({ reason: "InvalidShape" });
});
