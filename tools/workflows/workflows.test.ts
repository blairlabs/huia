// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vite-plus/test";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const workflowsDirectory = path.join(repoRoot, ".github/workflows");

function workflowFiles(): Array<{ name: string; source: string }> {
  return readdirSync(workflowsDirectory)
    .filter((file) => file.endsWith(".yml") || file.endsWith(".yaml"))
    .toSorted()
    .map((name) => ({
      name,
      source: readFileSync(path.join(workflowsDirectory, name), "utf8"),
    }));
}

describe("workflow security invariants", () => {
  it("pins every external GitHub Action to a 40-character commit SHA", () => {
    for (const { name, source } of workflowFiles()) {
      for (const match of source.matchAll(/uses:\s+([^@\s]+)@(\S+)/gu)) {
        const [, action, ref] = match;

        expect(ref, `${name}: ${action} must be pinned to a 40-char commit SHA`).toMatch(
          /^[a-f0-9]{40}$/u,
        );
      }
    }
  });

  it("sets persist-credentials: false on every checkout step", () => {
    for (const { name, source } of workflowFiles()) {
      const lines = source.split("\n");

      for (let index = 0; index < lines.length; index += 1) {
        if (!/uses:\s+(?:actions|useblacksmith)\/checkout@/u.test(lines[index])) continue;

        const block = lines.slice(index + 1, index + 6).join("\n");

        expect(
          block,
          `${name}:${index + 1} checkout step must set persist-credentials: false`,
        ).toMatch(/persist-credentials:\s*false/u);
      }
    }
  });

  it("enforces hash-pinning in zizmor.yml without ref-pin exemptions", () => {
    const zizmorConfig = readFileSync(path.join(repoRoot, "zizmor.yml"), "utf8");

    expect(zizmorConfig).toContain('"*": hash-pin');
    expect(zizmorConfig).not.toMatch(/ref-pin/u);
  });
});
