import { spawnSync } from "node:child_process";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test } from "vite-plus/test";

const PROMPT = pathToFileURL(path.join(import.meta.dirname, "prompt.ts")).href;

function ask(input: string) {
  const script = `
    import { ask, closePrompts } from ${JSON.stringify(PROMPT)};
    const answer = await ask("Name", "fallback");
    closePrompts();
    console.error(JSON.stringify({ tag: answer._tag, value: answer.success, failure: answer.failure?._tag }));
  `;

  return spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    encoding: "utf8",
    input,
  });
}

test("a typed answer is returned as a value", () => {
  const result = ask("alice\n");

  expect(result.status).toBe(0);
  expect(JSON.parse(result.stderr.trim().split("\n").at(-1) ?? "")).toEqual({
    tag: "Success",
    value: "alice",
  });
});

test("input that ends mid-prompt returns a failure instead of exiting the process", () => {
  const result = ask("");

  expect(result.status).toBe(0);
  expect(JSON.parse(result.stderr.trim().split("\n").at(-1) ?? "")).toEqual({
    tag: "Failure",
    failure: "PromptInputEndedError",
  });
});
