/// <reference types="node" />
import { readFileSync } from "node:fs";
import path from "node:path";
import { PR_TEMPLATE_PATH, isDependencyBumpAuthor, prBodyProblems } from "./lib/prBody.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const bodyPath = process.argv[2];
const author = process.env.PR_AUTHOR;

if (!bodyPath) {
  console.error("Usage: pnpm check:pr-body <body.md>  (use - to read the body from stdin)");
  process.exit(2);
}

if (author && isDependencyBumpAuthor(author)) {
  console.log(`The PR description check is skipped because ${author} authors this pull request.`);
  process.exit(0);
}

const template = readFileSync(path.join(ROOT, PR_TEMPLATE_PATH), "utf8");
const body = readFileSync(bodyPath === "-" ? 0 : bodyPath, "utf8");
const problems = prBodyProblems(template, body);

if (problems.length > 0) {
  console.error(`The PR description does not follow ${PR_TEMPLATE_PATH}:`);

  for (const problem of problems) console.error(`- ${problem}`);

  console.error(
    `Write every section from ${PR_TEMPLATE_PATH}, in order, then run the check again.`,
  );
  process.exit(1);
}

console.log(`The PR description follows ${PR_TEMPLATE_PATH}.`);
