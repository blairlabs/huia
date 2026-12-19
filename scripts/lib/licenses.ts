import { Data, Result } from "effect";
import { z } from "zod";
import { parseJson } from "../../shared/json.ts";

/** Zod schema for license audit output grouped by SPDX expression with package names and versions. */
export const licenseGroupsSchema = z.record(
  z.string(),
  z.array(z.object({ name: z.string(), versions: z.array(z.string()) })),
);

/** Parsed license audit map from SPDX expressions to packages and installed versions. */
export type LicenseGroups = z.infer<typeof licenseGroupsSchema>;

/** Failure returned when `pnpm licenses list --json` output is not valid JSON or does not have the expected shape. */
export class LicenseReportError extends Data.TaggedError("LicenseReportError")<{
  readonly operation: "parseLicenseReport";
  readonly reason: "InvalidJson" | "InvalidShape";
  readonly message: string;
  readonly cause: unknown;
}> {}

/**
 * Parse the JSON printed by `pnpm licenses list --json`.
 *
 * @returns The license groups, or `LicenseReportError` when the text is not JSON or not a map of SPDX expressions to packages.
 */
export function parseLicenseReport(text: string): Result.Result<LicenseGroups, LicenseReportError> {
  const parsed = parseJson(text);

  if (Result.isFailure(parsed)) {
    return Result.fail(
      new LicenseReportError({
        operation: "parseLicenseReport",
        reason: "InvalidJson",
        message:
          "The pnpm licenses output is not valid JSON. Run `pnpm licenses list --prod --json` and check its output.",
        cause: parsed.failure,
      }),
    );
  }

  const groups = licenseGroupsSchema.safeParse(parsed.success);

  if (!groups.success) {
    return Result.fail(
      new LicenseReportError({
        operation: "parseLicenseReport",
        reason: "InvalidShape",
        message:
          "The pnpm licenses output is not a map of licenses to packages. Update pnpm or check the output of `pnpm licenses list --prod --json`.",
        cause: groups.error,
      }),
    );
  }

  return Result.succeed(groups.data);
}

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
