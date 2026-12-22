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

const { signInStep } = await import("./sign-in.ts");

const files = { ".env": SETTINGS };

const ANSWERS = "y\nhttps://sso.example.org/o/huia\nclient-id\nclient-secret\n";

const discovered = () => new Response(null, { status: 200 });

const readEnv = Effect.gen(function* () {
  const convex = yield* ConvexCli;

  return yield* Effect.all({
    issuer: convex.readEnv("prod:key", "OIDC_ISSUER"),
    clientId: convex.readEnv("prod:key", "OIDC_CLIENT_ID"),
    clientSecret: convex.readEnv("prod:key", "OIDC_CLIENT_SECRET"),
    name: convex.readEnv("prod:key", "OIDC_NAME"),
  });
});

test("a provider whose discovery document loads is saved on Convex", async () => {
  const { outcome, sent, stdout } = await runStep(Effect.andThen(signInStep, readEnv), {
    input: `${ANSWERS}Authentik\n`,
    files,
    http: discovered,
  });

  expect(sent).toEqual(["GET https://sso.example.org/o/huia/.well-known/openid-configuration"]);
  expect(Result.getOrThrow(outcome)).toEqual({
    issuer: "https://sso.example.org/o/huia",
    clientId: "client-id",
    clientSecret: "client-secret",
    name: "Authentik",
  });
  expect(stdout).toContain('The sign-in page now shows "Continue with Authentik".');
});

test("skipping the provider saves nothing", async () => {
  const { outcome } = await runStep(Effect.andThen(signInStep, readEnv), { input: "\n", files });

  expect(Result.getOrThrow(outcome)).toMatchObject({ issuer: "", clientId: "" });
});

test("an issuer that answers with an error is asked for again", async () => {
  const { stdout, terminal } = await runStep(signInStep, {
    input: ANSWERS,
    files,
    http: () => new Response(null, { status: 404 }),
  });

  expect(stdout).toContain(
    "Could not load https://sso.example.org/o/huia/.well-known/openid-configuration. Check the issuer URL.",
  );
  expect(terminal).not.toContain("Client secret");
});

test.each(
  failureScenarios(signInStep, {
    CommandFailedError: {
      input: `${ANSWERS}\n`,
      files,
      http: discovered,
      commands: () => ({ code: 1 }),
    },
    CommandSpawnError: { input: `${ANSWERS}\n`, files, http: discovered, commands: "missing" },
    DotenvValueError: {
      input: `${ANSWERS}Club's "SSO"\n`,
      files,
      http: discovered,
      commands: () => ({}),
    },
    FileAccessError: { files: UNREADABLE_SETTINGS },
    QuitError: { files },
    SettingMissingError: {},
  }),
)("%s ends the step", async (tag, scenario) => {
  expect(await failureOf(signInStep, scenario)).toBe(tag);
});
