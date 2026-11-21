import { expect, test } from "vite-plus/test";
import { licenseProblems, type LicenseGroups } from "./licenses.ts";

function groupsOf(...licenses: string[]): LicenseGroups {
  return Object.fromEntries(
    licenses.map((license) => [license, [{ name: "example", versions: ["1.0.0"] }]]),
  );
}

test("permissive and weak copyleft licences pass", () => {
  const groups = groupsOf("MIT", "Apache-2.0", "MPL-2.0", "LGPL-3.0-or-later", "OFL-1.1");

  expect(licenseProblems(groups)).toEqual([]);
});

test("strong copyleft, source-available and unknown licences are reported with their packages", () => {
  const groups = groupsOf("GPL-3.0-only", "AGPL-3.0-or-later", "SSPL-1.0", "Unknown", "UNLICENSED");

  expect(licenseProblems(groups).map((problem) => problem.license)).toEqual([
    "GPL-3.0-only",
    "AGPL-3.0-or-later",
    "SSPL-1.0",
    "Unknown",
    "UNLICENSED",
  ]);
  expect(licenseProblems(groupsOf("GPL-3.0-only"))[0]?.packages).toEqual(["example@1.0.0"]);
});

test("an OR expression passes when one alternative is allowed", () => {
  expect(licenseProblems(groupsOf("(MIT OR GPL-3.0-only)"))).toEqual([]);
  expect(licenseProblems(groupsOf("(GPL-2.0-only OR GPL-3.0-only)"))).toHaveLength(1);
});

test("an AND expression fails when any term is denied", () => {
  expect(licenseProblems(groupsOf("MIT AND GPL-3.0-only"))).toHaveLength(1);
});
