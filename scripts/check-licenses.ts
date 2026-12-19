/// <reference types="node" />
import path from "node:path";
import { Result } from "effect";
import { licenseProblems, parseLicenseReport } from "./lib/licenses.ts";
import { runCommand } from "./lib/runCommand.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const project = process.argv[2] ?? ".";

const result = await runCommand("pnpm", ["licenses", "list", "--prod", "--json"], {
  cwd: path.resolve(ROOT, project),
});

if (Result.isFailure(result)) {
  console.error(`pnpm licenses failed in ${project}:\n${result.failure.message}`);
  process.exit(1);
}

if (result.success.code !== 0) {
  console.error(`pnpm licenses failed in ${project}:\n${result.success.stderr}`);
  process.exit(1);
}

const groups = parseLicenseReport(result.success.stdout);

if (Result.isFailure(groups)) {
  console.error(`pnpm licenses failed in ${project}:\n${groups.failure.message}`);
  process.exit(1);
}

const problems = licenseProblems(groups.success);

if (problems.length > 0) {
  console.error(`Production dependencies in ${project} carry denied licences:`);

  for (const { license, packages } of problems)
    console.error(`- ${license}: ${packages.join(", ")}`);

  console.error(
    "Replace the package, or change DENIED_LICENSE in scripts/lib/licenses.ts if its terms are acceptable.",
  );
  process.exit(1);
}

console.log(`Production dependencies in ${project} carry no denied licences.`);
