import { Effect, Layer, Redacted } from "effect";
import { expect, test } from "vite-plus/test";
import { recordCommands } from "./commands-test-helper.ts";
import { ConvexCli, convexCliLayerWithoutDependencies } from "./convex-cli.ts";
import { CommandFailedError, CommandOutputError, DotenvValueError } from "./errors.ts";
import type { RunResult } from "./run.ts";

function convexAnswering(answer: Partial<RunResult> = {}) {
  const { spawned, layer } = recordCommands(() => answer);
  const convexLayer = convexCliLayerWithoutDependencies.pipe(Layer.provide(layer));

  return {
    spawned,
    use: <A, E>(program: Effect.Effect<A, E, ConvexCli>) =>
      Effect.runPromise(Effect.provide(program, convexLayer)),
  };
}

test("environment variables are sent on stdin, with the deploy key in the environment", async () => {
  const { spawned, use } = convexAnswering();

  await use(
    ConvexCli.use((convex) =>
      convex.setEnv("prod:key", { APP_URL: "https://x.test", OLD: undefined, NAME: "Ann B" }),
    ),
  );

  expect(spawned).toHaveLength(1);
  expect(spawned[0]).toMatchObject({
    args: ["env", "set", "--force"],
    input: "APP_URL=https://x.test\nNAME='Ann B'\n",
    options: { env: { CONVEX_DEPLOY_KEY: "prod:key" }, stdout: "pipe" },
  });
});

test("a value that cannot be saved is refused before the CLI runs", async () => {
  const { spawned, use } = convexAnswering();

  const failure = await use(
    Effect.flip(ConvexCli.use((convex) => convex.setEnv("prod:key", { NAME: "two\nlines" }))),
  );

  expect(failure).toBeInstanceOf(DotenvValueError);
  expect(failure).toMatchObject({ reason: "ContainsNewline" });
  expect(spawned).toEqual([]);
});

test("a variable reads back without the CLI's trailing newline", async () => {
  const { spawned, use } = convexAnswering({ stdout: "secret\n" });

  expect(await use(ConvexCli.use((convex) => convex.readEnv("prod:key", "NAME")))).toBe("secret");
  expect(spawned[0]?.args).toEqual(["env", "get", "NAME"]);
});

test("the deployment's URLs are parsed from the CLI's output", async () => {
  const urls = { cloudUrl: "https://a.convex.cloud", siteUrl: "https://a.convex.site" };
  const { use } = convexAnswering({ stdout: JSON.stringify(urls) });

  expect(await use(ConvexCli.use((convex) => convex.readDeploymentUrls("prod:key")))).toEqual(urls);
});

test("an empty JWKS is unusable output that points at the backend", async () => {
  const { use } = convexAnswering({ stdout: "[]" });
  const failure = await use(Effect.flip(ConvexCli.use((convex) => convex.readLatestJwks("k"))));

  expect(failure).toBeInstanceOf(CommandOutputError);
  expect(failure).toMatchObject({ operation: "readLatestJwks", reason: "UnexpectedShape" });
  expect(failure.message).toContain("Check that the backend is up to date");
});

test("a deploy that fails keeps its exit code, and run reports one as a value", async () => {
  const { use } = convexAnswering({ code: 4, stderr: "broken" });

  const failure = await use(
    Effect.flip(ConvexCli.use((convex) => convex.deployBackend(Redacted.make("k")))),
  );

  expect(failure).toBeInstanceOf(CommandFailedError);
  expect(failure).toMatchObject({ subcommand: "deploy", exitCode: 4, stderr: "broken" });
  expect(await use(ConvexCli.use((convex) => convex.run(["login"])))).toMatchObject({
    code: 4,
    stderr: "broken",
  });
});
