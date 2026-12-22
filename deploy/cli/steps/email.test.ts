import { Effect, Result } from "effect";
import { expect, test } from "vite-plus/test";
import {
  SETTINGS,
  UNREADABLE_SETTINGS,
  failureOf,
  failureScenarios,
  runStep,
} from "./step-test-helper.ts";

const { ConvexCli } = await import("../convex-cli.ts");

const { emailStep } = await import("./email.ts");

const files = { ".env": SETTINGS };

const ANSWERS = "re_key\nClub <events@mail.example.org>\n";

const readEnv = Effect.gen(function* () {
  const convex = yield* ConvexCli;

  return yield* Effect.all({
    key: convex.readEnv("prod:key", "RESEND_API_KEY"),
    from: convex.readEnv("prod:key", "EMAIL_FROM"),
  });
});

/** A Resend account holding mail.example.org, whose status moves on each time it is read. */
function resendDomain(statuses: readonly string[]) {
  let reads = 0;

  return ({ url }: Request) => {
    const { pathname } = new URL(url);

    if (pathname === "/domains") {
      return Response.json({ data: [{ id: "d1", name: "mail.example.org" }] });
    }

    if (pathname === "/domains/d1/verify") return Response.json({ id: "d1" });

    const status = statuses[Math.min(reads, statuses.length - 1)];

    reads += 1;

    return Response.json({
      id: "d1",
      name: "mail.example.org",
      status,
      records: [{ type: "MX", name: "send", value: "feedback.example.com", priority: 10 }],
    });
  };
}

test("a sender on a verified domain is saved on Convex with the key", async () => {
  const { outcome } = await runStep(Effect.andThen(emailStep, readEnv), { input: ANSWERS, files });

  expect(Result.getOrThrow(outcome)).toEqual({
    key: "re_key",
    from: "Club <events@mail.example.org>",
  });
});

test("a blank key skips email", async () => {
  const { outcome } = await runStep(Effect.andThen(emailStep, readEnv), { input: "\n", files });

  expect(Result.getOrThrow(outcome)).toEqual({ key: "", from: "" });
});

test("a sender with no domain is asked for again", async () => {
  const { stdout } = await runStep(emailStep, { input: "re_key\nevents\n", files });

  expect(stdout).toContain("events has no domain Huia can send from.");
});

test("an unverified domain shows its records and is checked every 15 seconds until verified", async () => {
  const { outcome, seconds, stdout } = await runStep(emailStep, {
    input: `${ANSWERS}\n`,
    files,
    http: resendDomain(["not_started", "pending", "pending", "verified"]),
  });

  expect(Result.isSuccess(outcome)).toBe(true);
  expect(stdout).toContain("MX     send  feedback.example.com  priority 10");
  expect(seconds).toBeGreaterThanOrEqual(30);
  expect(seconds).toBeLessThan(45);
});

test("a domain that fails verification shows its records and waits for Enter again", async () => {
  const { outcome, stdout } = await runStep(emailStep, {
    input: `${ANSWERS}\n\n`,
    files,
    http: resendDomain(["not_started", "failed", "verified"]),
  });

  expect(Result.isSuccess(outcome)).toBe(true);
  expect(stdout).toContain("Resend reports failed. Check the records below, then try again.");
});

test.each(
  failureScenarios(emailStep, {
    CommandFailedError: { input: ANSWERS, files, commands: () => ({ code: 1 }) },
    CommandSpawnError: { input: ANSWERS, files, commands: "missing" },
    DotenvValueError: {
      input: `re_key\nClub's "events" <events@mail.example.org>\n`,
      files,
      commands: () => ({}),
    },
    FileAccessError: { input: ANSWERS, files: UNREADABLE_SETTINGS },
    HttpRequestError: { input: ANSWERS, files, http: () => new Response("<html>ok</html>") },
    QuitError: {},
    ServiceApiError: {
      input: ANSWERS,
      files,
      http: () => Response.json({ message: "API key is invalid" }, { status: 401 }),
    },
    SettingMissingError: { input: ANSWERS },
  }),
)("%s ends the step", async (tag, scenario) => {
  expect(await failureOf(emailStep, scenario)).toBe(tag);
});
