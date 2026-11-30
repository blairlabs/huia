import { expect, test } from "vite-plus/test";
import { licenseProblems, type LicenseGroups } from "./licenses.ts";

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
