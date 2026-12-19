import { spawnSync } from "node:child_process";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Result } from "effect";
import { parseJson } from "../../shared/json.ts";
import { expect, test } from "vite-plus/test";

const href = (file: string) => pathToFileURL(path.join(import.meta.dirname, file)).href;

function retrying(failure: "Unreachable" | "InvalidJson" | "Other", input: string) {
  const script = `
    import { Result } from "effect";
    import { HttpRequestError, ReleaseError } from ${JSON.stringify(href("errors.ts"))};
    import { retryWhileUnreachable } from ${JSON.stringify(href("retry.ts"))};
    let attempts = 0;
    const outcome = await retryWhileUnreachable(() => {
      attempts += 1;
      if (attempts > 1) return Promise.resolve(Result.succeed("done"));
      const failure = ${JSON.stringify(failure)} === "Other"
        ? new ReleaseError({ operation: "readRelease", reason: "NotRecorded", message: "no release" })
        : new HttpRequestError({ operation: "fetchJson", reason: ${JSON.stringify(failure)}, host: "example.org", status: null, message: "Could not reach example.org.", cause: null });
      return Promise.resolve(Result.fail(failure));
    });
    console.error(JSON.stringify({ attempts, tag: outcome._tag, failure: outcome.failure?._tag }));
  `;

  const result = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    encoding: "utf8",
    input,
  });

  return {
    status: result.status,
    stdout: result.stdout,
    outcome: Result.getOrThrow(parseJson(result.stderr.trim().split("\n").at(-1) ?? "")),
  };
}

test("an unreachable host is retried when the user agrees", () => {
  const result = retrying("Unreachable", "y\n");

  expect(result.outcome).toEqual({ attempts: 2, tag: "Success" });
  expect(result.stdout).toContain("Could not reach example.org.");
});

test("declining the retry stops after one attempt and shows the network message only once", () => {
  const result = retrying("Unreachable", "n\n");

  expect(result.outcome).toEqual({ attempts: 1, tag: "Failure", failure: "RetryDeclinedError" });
  expect(result.stdout.split("Could not reach example.org.")).toHaveLength(2);
});

test("a failure that is not a network failure is returned without asking", () => {
  const result = retrying("InvalidJson", "");

  expect(result.outcome).toEqual({ attempts: 1, tag: "Failure", failure: "HttpRequestError" });
  expect(result.stdout).not.toContain("Try again?");
  expect(retrying("Other", "").outcome).toMatchObject({ attempts: 1, failure: "ReleaseError" });
});

test("input that ends at the retry question returns the prompt failure", () => {
  expect(retrying("Unreachable", "").outcome).toMatchObject({
    tag: "Failure",
    failure: "PromptInputEndedError",
  });
});
