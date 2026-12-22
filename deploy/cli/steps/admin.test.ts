import { Result } from "effect";
import { expect, test } from "vite-plus/test";
import { bunConnectionRefused } from "../http-test-helper.ts";
import {
  SETTINGS,
  UNREADABLE_SETTINGS,
  failureOf,
  failureScenarios,
  runStep,
} from "./step-test-helper.ts";

const { adminStep } = await import("./admin.ts");

const files = { ".env": SETTINGS };

const PASSWORD = "correct-horse-battery";

const ANSWERS = `Ann\nann@example.org\n${PASSWORD}\n${PASSWORD}\n`;

test("the admin is created on the saved deployment", async () => {
  const { outcome, sent, stdout } = await runStep(adminStep, {
    input: ANSWERS,
    files,
    http: () => Response.json({ status: "success" }),
  });

  expect(Result.isSuccess(outcome)).toBe(true);
  expect(sent).toEqual(["POST https://test.convex.cloud/api/action"]);
  expect(stdout).toContain("ann@example.org is an admin.");
  expect(stdout).not.toContain(PASSWORD);
});

test("a password that is too short or typed differently is asked for again", async () => {
  const { outcome, stdout } = await runStep(adminStep, {
    input: `Ann\nann@example.org\nshort\n${PASSWORD}\n${PASSWORD}2\n${PASSWORD}\n${PASSWORD}\n`,
    files,
    http: () => Response.json({ status: "success" }),
  });

  expect(Result.isSuccess(outcome)).toBe(true);
  expect(stdout).toMatch(/Use \d+ to \d+ characters\./);
  expect(stdout).toContain("The passwords did not match. Type both again.");
});

test.each(
  failureScenarios(adminStep, {
    ConvexActionError: { input: ANSWERS, files, http: () => Response.json({ unexpected: true }) },
    FileAccessError: { files: UNREADABLE_SETTINGS },
    HttpRequestError: { input: ANSWERS, files, http: () => new Response("<html>ok</html>") },
    QuitError: { files },
    RetryDeclinedError: {
      input: `${ANSWERS}n\n`,
      files,
      http: () => {
        throw bunConnectionRefused();
      },
    },
    SettingMissingError: {},
  }),
)("%s ends the step", async (tag, scenario) => {
  expect(await failureOf(adminStep, scenario)).toBe(tag);
});
