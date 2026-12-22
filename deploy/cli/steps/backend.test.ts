import path from "node:path";
import { ConfigProvider, Effect, Result } from "effect";
import { expect, test } from "vite-plus/test";
import type { SpawnedCommand } from "../commands-test-helper.ts";
import { ConvexSetupError } from "../errors.ts";
import { readFile } from "../files-test-helper.ts";
import type { RunResult } from "../run.ts";
import {
  SETTINGS,
  UNREADABLE_SETTINGS,
  UNSAVEABLE_SETTINGS,
  failureOf,
  failureScenarios,
  root,
  runStep,
} from "./step-test-helper.ts";

const { ConvexCli } = await import("../convex-cli.ts");

const { backendStep, convexStep } = await import("./backend.ts");

const CONVEX_ANSWERS = {
  login: {},
  "project create": {
    stderr: "✔ Created project huia-1 in team acme, view it at https://x.test\n",
  },
  "deployment create": {},
  "deployment token": { stdout: "Created a deploy key:\nprod:acme|key\n" },
} satisfies Record<string, Partial<RunResult>>;

/** A Convex account that answers each command as the CLI does, except those in `changes`. */
function convexAccount(changes: Record<string, Partial<RunResult>> = {}) {
  const ran: string[] = [];
  const answers = Object.entries({ ...CONVEX_ANSWERS, ...changes });

  const commands = ({ args }: SpawnedCommand) => {
    const command = args.join(" ");

    ran.push(command);

    return answers.find(([start]) => command.startsWith(start))?.[1] ?? {};
  };

  return { ran, commands };
}

test("the convex step creates the project and deployment and saves the deploy key", async () => {
  const { ran, commands } = convexAccount();
  const { outcome } = await runStep(convexStep, { input: "\n", commands });

  expect(Result.isSuccess(outcome)).toBe(true);
  expect(ran.slice(1, 3)).toEqual([
    "project create huia",
    "deployment create acme:huia-1:production --type prod --default",
  ]);
  expect(await readFile(path.join(root, ".env"))).toBe(
    [
      "CONVEX_PROJECT=acme:huia-1",
      "CONVEX_DEPLOYMENT_CREATED=acme:huia-1:production",
      "CONVEX_DEPLOY_KEY='prod:acme|key'",
      "",
    ].join("\n"),
  );
});

test("running the convex step again keeps the project and deployment it created", async () => {
  const { ran, commands } = convexAccount();

  const { outcome } = await runStep(convexStep, {
    files: {
      ".env": "CONVEX_PROJECT=acme:huia-1\nCONVEX_DEPLOYMENT_CREATED=acme:huia-1:production\n",
    },
    commands,
  });

  expect(Result.isSuccess(outcome)).toBe(true);
  expect(ran.map((command) => command.split(" ").slice(0, 2).join(" "))).toEqual([
    "login --device-name",
    "deployment token",
  ]);
});

test.each([
  ["Events Server.local", "huia-Events-Server-local"],
  ["", "huia-server"],
])("a server named %o signs in to Convex as %s", async (hostName, device) => {
  const { ran, commands } = convexAccount();

  await runStep(
    Effect.provideService(
      convexStep,
      ConfigProvider.ConfigProvider,
      ConfigProvider.fromEnv({ env: { HUIA_HOST_NAME: hostName } }),
    ),
    { input: "\n", commands },
  );

  expect(ran[0]).toBe(`login --device-name ${device} --no-open`);
  expect(ran.at(-1)).toContain(`deployment token create ${device} `);
});

test.each([
  ["login", { code: 1 }, { operation: "login", reason: "NonZeroExit" }],
  ["project create", { code: 1 }, { operation: "createProject", reason: "NonZeroExit" }],
  [
    "project create",
    { stderr: "Done" },
    { operation: "createProject", reason: "UnexpectedOutput" },
  ],
  ["deployment create", { code: 1 }, { operation: "createDeployment", reason: "NonZeroExit" }],
  ["deployment token", { code: 1 }, { operation: "createDeployKey", reason: "NonZeroExit" }],
  [
    "deployment token",
    { stdout: "dev:key" },
    { operation: "createDeployKey", reason: "UnexpectedOutput" },
  ],
])("a convex %s that answers %o stops the convex step", async (command, answer, failure) => {
  const { commands } = convexAccount({ [command]: answer });
  const { outcome } = await runStep(convexStep, { input: "\n", commands });

  expect(Result.isFailure(outcome) && outcome.failure).toBeInstanceOf(ConvexSetupError);
  expect(Result.isFailure(outcome) && outcome.failure).toMatchObject(failure);
});

test.each(
  failureScenarios(convexStep, {
    CommandSpawnError: { commands: "missing" },
    ConvexSetupError: { commands: () => ({ code: 1 }) },
    DotenvValueError: {
      input: "\n",
      files: { ".env": UNSAVEABLE_SETTINGS },
      commands: convexAccount().commands,
    },
    FileAccessError: { files: UNREADABLE_SETTINGS },
    QuitError: {},
  }),
)("%s ends the convex step", async (tag, scenario) => {
  expect(await failureOf(convexStep, scenario)).toBe(tag);
});

const readEnv = Effect.gen(function* () {
  const convex = yield* ConvexCli;

  return yield* Effect.all({
    appUrl: convex.readEnv("prod:key", "APP_URL"),
    authSecret: convex.readEnv("prod:key", "BETTER_AUTH_SECRET"),
    proxySecret: convex.readEnv("prod:key", "AUTH_PROXY_SECRET"),
    jwks: convex.readEnv("prod:key", "JWKS"),
  });
});

const BACKEND_SETTINGS = "CONVEX_DEPLOY_KEY=prod:key\nHUIA_APP_URL=https://events.example.org\n";

test("the backend step sets new secrets and keys, and saves the proxy secret and URLs", async () => {
  const { outcome } = await runStep(Effect.andThen(backendStep, readEnv), {
    files: { ".env": BACKEND_SETTINGS },
  });

  const env = Result.getOrThrow(outcome);

  expect(env).toMatchObject({
    appUrl: "https://events.example.org",
    authSecret: expect.stringMatching(/^[\da-f]{64}$/),
    proxySecret: expect.stringMatching(/^[\da-f]{64}$/),
    jwks: expect.stringContaining("publicKey"),
  });
  expect(await readFile(path.join(root, ".env"))).toBe(
    `${BACKEND_SETTINGS}AUTH_PROXY_SECRET=${env.proxySecret}\nCONVEX_URL=https://test.convex.cloud\nCONVEX_SITE_URL=https://test.convex.site\n`,
  );
});

test("the backend step keeps secrets and keys the deployment already has, so sessions survive", async () => {
  const saved = {
    BETTER_AUTH_SECRET: "a".repeat(64),
    AUTH_PROXY_SECRET: "b".repeat(64),
    JWKS: "[saved]",
  };

  const { outcome } = await runStep(
    ConvexCli.use((convex) => convex.setEnv("prod:key", saved)).pipe(
      Effect.andThen(backendStep),
      Effect.andThen(readEnv),
    ),
    { files: { ".env": BACKEND_SETTINGS } },
  );

  expect(Result.getOrThrow(outcome)).toMatchObject({
    authSecret: saved.BETTER_AUTH_SECRET,
    proxySecret: saved.AUTH_PROXY_SECRET,
    jwks: saved.JWKS,
  });
});

test.each(
  failureScenarios(backendStep, {
    CommandFailedError: { files: { ".env": SETTINGS }, commands: () => ({ code: 1 }) },
    CommandOutputError: { files: { ".env": SETTINGS }, commands: () => ({ stdout: "not json" }) },
    CommandSpawnError: { files: { ".env": SETTINGS }, commands: "missing" },
    DotenvValueError: { files: { ".env": UNSAVEABLE_SETTINGS } },
    FileAccessError: { files: UNREADABLE_SETTINGS },
    SettingMissingError: {},
  }),
)("%s ends the backend step", async (tag, scenario) => {
  expect(await failureOf(backendStep, scenario)).toBe(tag);
});
