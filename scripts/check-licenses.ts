/// <reference types="node" />
import path from "node:path";
import { Console, Data, Effect } from "effect";
import { Argument, Command } from "effect/cli";
import { exitWith, runCommandLine, runScript } from "./lib/cli.ts";
import { licenseProblems, parseLicenseReport } from "./lib/licenses.ts";
import { runCommand } from "./lib/runCommand.ts";

const ROOT = path.resolve(import.meta.dirname, "..");

class LicenseListError extends Data.TaggedError("LicenseListError")<{
  readonly operation: "listLicenses";
  readonly reason: "SpawnFailed" | "NonZeroExit" | "InvalidReport";
  readonly project: string;
  readonly message: string;
  readonly cause?: unknown;
}> {}

class DeniedLicenseError extends Data.TaggedError("DeniedLicenseError")<{
  readonly operation: "checkLicenses";
  readonly reason: "DeniedLicense";
  readonly project: string;
  readonly message: string;
}> {}

const listLicenses = Effect.fn("listLicenses")(function* (project: string) {
  const listFailure = (reason: LicenseListError["reason"], detail: string, cause?: unknown) =>
    new LicenseListError({
      operation: "listLicenses",
      reason,
      project,
      message: `pnpm licenses failed in ${project}:\n${detail}`,
      cause,
    });

  const { code, stdout, stderr } = yield* runCommand(
    "pnpm",
    ["licenses", "list", "--prod", "--json"],
    { cwd: path.resolve(ROOT, project) },
  ).pipe(
    Effect.catchTag("CommandSpawnError", (error) =>
      Effect.fail(listFailure("SpawnFailed", error.message, error)),
    ),
  );

  if (code !== 0) return yield* listFailure("NonZeroExit", stderr);

  return yield* Effect.fromResult(parseLicenseReport(stdout)).pipe(
    Effect.catchTag("LicenseReportError", (error) =>
      Effect.fail(listFailure("InvalidReport", error.message, error)),
    ),
  );
});

const checkLicenses = Command.make(
  "check-licenses",
  {
    project: Argument.String("project").pipe(
      Argument.withDescription("Directory of the project to check, from the repository root."),
      Argument.withDefault("."),
    ),
  },
  Effect.fn(function* ({ project }) {
    const problems = licenseProblems(yield* listLicenses(project));

    if (problems.length > 0) {
      return yield* new DeniedLicenseError({
        operation: "checkLicenses",
        reason: "DeniedLicense",
        project,
        message: [
          `Production dependencies in ${project} carry denied licences:`,
          ...problems.map(({ license, packages }) => `- ${license}: ${packages.join(", ")}`),
          "Replace the package, or change DENIED_LICENSE in scripts/lib/licenses.ts if its terms are acceptable.",
        ].join("\n"),
      });
    }

    yield* Console.log(`Production dependencies in ${project} carry no denied licences.`);
  }),
).pipe(Command.withDescription("Check that production dependencies carry no denied licences."));

runScript(
  runCommandLine(checkLicenses).pipe(
    Effect.catchTags({ LicenseListError: exitWith(1), DeniedLicenseError: exitWith(1) }),
  ),
);
