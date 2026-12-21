import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { inspect } from "node:util";
import { NodeServices } from "@effect/platform-node";
import { Effect, Layer } from "effect";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { recordCommands } from "./commandsTestHelper.ts";
import {
  Infisical,
  InfisicalSetupError,
  infisicalLayer,
  infisicalLayerWithoutDependencies,
  infisicalTestLayer,
} from "./infisical.ts";

afterEach(() => {
  vi.unstubAllEnvs();
});

function infisicalAnswering(answer: ReturnType<NonNullable<Parameters<typeof recordCommands>[0]>>) {
  const { spawned, layer } = recordCommands(() => answer);

  const infisicalRecorded = infisicalLayerWithoutDependencies.pipe(
    Layer.provide(layer),
    Layer.provide(NodeServices.layer),
  );

  return {
    spawned,
    use: <A, E>(program: Effect.Effect<A, E, Infisical>) =>
      Effect.runPromise(Effect.provide(program, infisicalRecorded)),
  };
}

test("a missing Infisical CLI is reported with install guidance", async () => {
  vi.stubEnv("PATH", mkdtempSync(path.join(tmpdir(), "empty-bin-")));

  const failure = await Effect.runPromise(
    Effect.flip(Infisical.use((infisical) => infisical.assertReady)).pipe(
      Effect.provide(infisicalLayer),
    ),
  );

  expect(failure).toBeInstanceOf(InfisicalSetupError);
  expect(failure).toMatchObject({
    operation: "assertInfisicalReady",
    reason: "CliMissing",
  });
  expect(failure.message).toContain("nix develop");
});

test("exported secrets keep only string key and value pairs", async () => {
  const { spawned, use } = infisicalAnswering({
    stdout: `[{"key":"A","value":"1"},{"key":"B","value":2},{"key":"C"}]`,
  });

  expect(await use(Infisical.use((infisical) => infisical.readFolder("/web")))).toEqual({ A: "1" });
  expect(spawned).toMatchObject([
    {
      command: "infisical",
      args: ["export", "--env=dev", "--path=/web", "--format=json", "--silent"],
    },
  ]);
});

test("an export that exits non-zero names the folder and the last stderr line", async () => {
  const { use } = infisicalAnswering({ code: 1, stderr: "first\nnot logged in\n" });

  const failure = await use(
    Effect.flip(Infisical.use((infisical) => infisical.readFolder("/web"))),
  );

  expect(failure).toBeInstanceOf(InfisicalSetupError);
  expect(failure).toMatchObject({
    operation: "readInfisicalFolder",
    reason: "ExportFailed",
    folder: "/web",
  });
  expect(failure.message).toContain("not logged in");
  expect(failure.message).not.toContain("first");
});

test.each([
  ["a JSON object", `{"key":"A","value":"sk_live_1"}`],
  ["text that is not JSON", `[{"key":"A","value":sk_live_1}]`],
])(
  "an export that is %s is reported without its secrets instead of treated as empty",
  async (_name, stdout) => {
    const { use } = infisicalAnswering({ stdout });

    const failure = await use(
      Effect.flip(Infisical.use((infisical) => infisical.readFolder("/convex"))),
    );

    expect(failure).toBeInstanceOf(InfisicalSetupError);
    expect(failure).toMatchObject({
      reason: "InvalidExport",
      folder: "/convex",
    });
    expect(inspect(failure, { depth: null })).not.toContain("sk_live");
  },
);

test("infisicalTestLayer is ready and holds no secrets, without running the CLI", async () => {
  vi.stubEnv("PATH", "");

  const secrets = await Effect.runPromise(
    Infisical.use((infisical) =>
      Effect.andThen(infisical.assertReady, infisical.readFolder("/web")),
    ).pipe(Effect.provide(infisicalTestLayer)),
  );

  expect(secrets).toEqual({});
});
