// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// The model pays for every injected byte on every turn, so growth is a decision,
// not a refactor side effect: recompute the numbers here and update budget.json.
// AGENTS.md, CLAUDE.md and CONTEXT.md are injected; so are each skill's name and
// description. Skill bodies are read on demand, so they are not counted.

const repoRoot = path.resolve(import.meta.dirname, "../..");
const skillsDirectory = path.join(repoRoot, ".agents/skills");

type Budget = {
  agentsMdBytes: number;
  claudeMdBytes: number;
  contextMdBytes: number;
  skillCatalogBytes: number;
};

const budget: Budget = JSON.parse(
  readFileSync(path.join(import.meta.dirname, "budget.json"), "utf8"),
);

const utf8Bytes = (text: string) => Buffer.byteLength(text, "utf8");
const bytesOf = (file: string) => utf8Bytes(readFileSync(path.join(repoRoot, file), "utf8"));

/** One frontmatter value, with a folded or quoted block flattened to one line. */
function frontmatterValue(source: string, field: string): string {
  const frontmatter = /^---\n([\s\S]*?)\n---/u.exec(source)?.[1];

  if (frontmatter === undefined) throw new Error("SKILL.md has no frontmatter");

  const lines = frontmatter.split("\n");
  const start = lines.findIndex((line) => line.startsWith(`${field}:`));

  if (start === -1) throw new Error(`SKILL.md frontmatter has no ${field}`);

  const value = [lines[start].slice(field.length + 1)];

  for (const line of lines.slice(start + 1)) {
    if (!/^\s+\S/u.test(line)) break;
    value.push(line);
  }

  return value
    .join(" ")
    .replaceAll(/\s+/gu, " ")
    .trim()
    .replace(/^[>|][+-]?\s*/u, "")
    .replaceAll(/^["']|["']$/gu, "");
}

function skillCatalogBytes(): number {
  let total = 0;

  for (const entry of readdirSync(skillsDirectory, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;

    const source = readFileSync(path.join(skillsDirectory, entry.name, "SKILL.md"), "utf8");
    const name = frontmatterValue(source, "name");
    const description = frontmatterValue(source, "description");

    total += utf8Bytes(`name: ${name}\ndescription: ${description}\n`);
  }

  return total;
}

describe("agent context budget", () => {
  it("matches the committed budget", () => {
    const measured = {
      agentsMdBytes: bytesOf("AGENTS.md"),
      claudeMdBytes: bytesOf("CLAUDE.md"),
      contextMdBytes: bytesOf("CONTEXT.md"),
      skillCatalogBytes: skillCatalogBytes(),
    };

    expect(measured).toEqual(budget);
  });
});
