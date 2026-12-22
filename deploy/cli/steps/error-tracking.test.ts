import path from "node:path";
import { Result } from "effect";
import { expect, test } from "vite-plus/test";
import { readFile } from "../files-test-helper.ts";
import { failureOf, failureScenarios, root, runStep } from "./step-test-helper.ts";

const { errorTrackingStep } = await import("./error-tracking.ts");

const DSN = "https://key@errors.example.org/1";

const installed = { "huia/compose.yaml": "" };

test("a DSN is saved for the service, which restarts to use it", async () => {
  const started: string[] = [];

  const { outcome, stdout } = await runStep(errorTrackingStep, {
    input: `y\n${DSN}\n`,
    files: installed,
    commands: ({ args }) => {
      if (args.includes("up")) started.push(path.basename(args[2] ?? ""));

      return {};
    },
  });

  expect(Result.isSuccess(outcome)).toBe(true);
  expect(started).toEqual(["huia"]);
  expect(await readFile(path.join(root, "huia", ".env"))).toBe(`VITE_SENTRY_DSN=${DSN}\n`);
  expect(stdout).toContain("Error reporting is on.");
});

test("declining removes a DSN saved earlier", async () => {
  const { stdout } = await runStep(errorTrackingStep, {
    input: "n\n",
    files: { "huia/.env": `VITE_SENTRY_DSN=${DSN}\nHUIA_TAG=v1.0.0\n` },
  });

  expect(await readFile(path.join(root, "huia", ".env"))).toBe("HUIA_TAG=v1.0.0\n");
  expect(stdout).toContain("Error reporting is off.");
});

test("a DSN that is not a URL is asked for again", async () => {
  const { terminal } = await runStep(errorTrackingStep, { input: "y\nnot-a-url\n" });

  expect(terminal).toContain("That is not a URL. Paste the DSN from your Sentry project");
});

test.each(
  failureScenarios(errorTrackingStep, {
    CommandFailedError: { input: "n\n", files: installed, commands: () => ({ code: 1 }) },
    CommandSpawnError: { input: "n\n", files: installed, commands: "missing" },
    DotenvValueError: { input: "n\n", files: { "huia/.env": `NOTE=it's "here"` } },
    FileAccessError: { input: "n\n", files: { huia: "not a directory" } },
    QuitError: {},
  }),
)("%s ends the step", async (tag, scenario) => {
  expect(await failureOf(errorTrackingStep, scenario)).toBe(tag);
});
