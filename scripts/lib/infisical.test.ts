import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { inspect } from "node:util";
import { NodeServices } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { afterEach, expect, vi } from "vite-plus/test";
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
      Effect.provide(program, infisicalRecorded),
  };
}

it.live("a missing Infisical CLI is reported with install guidance", () =>
  Effect.gen(function* () {
    vi.stubEnv("PATH", mkdtempSync(path.join(tmpdir(), "empty-bin-")));

    const failure = yield* Effect.flip(Infisical.use((infisical) => infisical.assertReady)).pipe(
      Effect.provide(infisicalLayer),
    );

    expect(failure).toBeInstanceOf(InfisicalSetupError);
    expect(failure).toMatchObject({
      operation: "assertInfisicalReady",
      reason: "CliMissing",
    });
    expect(failure.message).toContain("nix develop");
  }),
);

it.live("exported secrets keep only string key and value pairs", () =>
  Effect.gen(function* () {
    const { spawned, use } = infisicalAnswering({
      stdout: `[{"key":"A","value":"1"},{"key":"B","value":2},{"key":"C"}]`,
    });

    expect(yield* use(Infisical.use((infisical) => infisical.readFolder("/web")))).toEqual({
      A: "1",
    });
    expect(spawned).toMatchObject([
      {
        command: "infisical",
        args: ["export", "--env=dev", "--path=/web", "--format=json", "--silent"],
      },
    ]);
  }),
);

it.live("an export that exits non-zero names the folder and the last stderr line", () =>
  Effect.gen(function* () {
    const { use } = infisicalAnswering({ code: 1, stderr: "first\nnot logged in\n" });

    const failure = yield* use(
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
  }),
);

it.live.each([
  ["a JSON object", `{"key":"A","value":"sk_live_1"}`],
  ["text that is not JSON", `[{"key":"A","value":sk_live_1}]`],
] as const)(
  "an export that is %s is reported without its secrets instead of treated as empty",
  ([_name, stdout]) =>
    Effect.gen(function* () {
      const { use } = infisicalAnswering({ stdout });

      const failure = yield* use(
        Effect.flip(Infisical.use((infisical) => infisical.readFolder("/convex"))),
      );

      expect(failure).toBeInstanceOf(InfisicalSetupError);
      expect(failure).toMatchObject({
        reason: "InvalidExport",
        folder: "/convex",
      });
      expect(inspect(failure, { depth: null })).not.toContain("sk_live");
    }),
);

it.live("infisicalTestLayer is ready and holds no secrets, without running the CLI", () =>
  Effect.gen(function* () {
    vi.stubEnv("PATH", "");

    const secrets = yield* Infisical.use((infisical) =>
      Effect.andThen(infisical.assertReady, infisical.readFolder("/web")),
    ).pipe(Effect.provide(infisicalTestLayer));

    expect(secrets).toEqual({});
  }),
);
