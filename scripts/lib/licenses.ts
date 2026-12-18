import { z } from "zod";

/** Zod schema for license audit output grouped by SPDX expression with package names and versions. */
export const licenseGroupsSchema = z.record(
  z.string(),
  z.array(z.object({ name: z.string(), versions: z.array(z.string()) })),
);

/** Parsed license audit map from SPDX expressions to packages and installed versions. */
export type LicenseGroups = z.infer<typeof licenseGroupsSchema>;

/** Report entry for a denied license expression and its `name@version` package list. */
export type LicenseProblem = { license: string; packages: string[] };

const DENIED_LICENSE =
  /^(?:A?GPL(?!-3\.0|-2\.0(?:-or-later|\+))|SSPL|BUSL|CC-BY-NC|UNLICENSED|UNKNOWN|SEE LICENSE)/iu;

function isDeniedAlternative(alternative: string): boolean {
  return alternative.split(/\s+AND\s+/iu).some((term) => DENIED_LICENSE.test(term.trim()));
}

function isDeniedExpression(expression: string): boolean {
  const alternatives = expression.replaceAll(/[()]/gu, "").split(/\s+OR\s+/iu);

  return alternatives.every(isDeniedAlternative);
}

/** Return license groups with no permitted `OR` alternative after stripping parentheses. */
export function licenseProblems(groups: LicenseGroups): LicenseProblem[] {
  return Object.entries(groups)
    .filter(([license]) => isDeniedExpression(license))
    .map(([license, packages]) => ({
      license,
      packages: packages.flatMap((entry) =>
        entry.versions.map((version) => `${entry.name}@${version}`),
      ),
    }));
}
