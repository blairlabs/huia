import { existsSync } from "node:fs";
import { NodeServices } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { Effect, Layer, Predicate } from "effect";
import { expect } from "vite-plus/test";
import { recordCommands } from "./commandsTestHelper.ts";
import type { SpawnedCommand } from "./commandsTestHelper.ts";
import { CONVEX_BIN } from "./convex.ts";
import type { ConvexTarget } from "./convex.ts";
import {
  ConvexCli,
  ConvexCommandError,
  convexCliLayer,
  convexCliLayerWithoutDependencies,
} from "./convexCli.ts";
import { itemAt } from "../../shared/item-at-test-helper.ts";

const cloud: ConvexTarget = { kind: "cloud", deployment: "dev:huia" };

function convexAnswering(answer: Parameters<typeof recordCommands>[0]) {
  const { spawned, layer } = recordCommands(answer);

  const convexLayer = convexCliLayerWithoutDependencies.pipe(
    Layer.provide(layer),
    Layer.provide(NodeServices.layer),
  );

  return {
    spawned,
    use: <A, E>(program: Effect.Effect<A, E, ConvexCli>) => Effect.provide(program, convexLayer),
  };
}

function tempDirectoryOf({ env }: SpawnedCommand["options"]): string {
  return Predicate.isString(env?.TMPDIR) ? env.TMPDIR : "";
}

function convexCalls(spawned: readonly SpawnedCommand[]) {
  return spawned.flatMap(({ command, args, input }) =>
    command === CONVEX_BIN ? [{ args, input }] : [],
  );
}

it.live("a Convex command that exits non-zero reports its arguments, code and stderr", () =>
  Effect.gen(function* () {
    const failure = yield* Effect.flip(
      ConvexCli.use((convex) => convex.run(cloud, ["definitely-not-a-command"], { quiet: true })),
    ).pipe(Effect.provide(convexCliLayer));

    expect(failure).toBeInstanceOf(ConvexCommandError);
    expect(failure).toMatchObject({
      operation: "runConvex",
      reason: "NonZeroExit",
      args: ["definitely-not-a-command"],
    });
    expect(failure.exitCode).not.toBe(0);
    expect(failure.message).toContain("definitely-not-a-command");
  }),
);

it.live(
  "the CLI runs in its own temp directory, whose leftovers are stopped before it is removed",
  () =>
    Effect.gen(function* () {
      const existed: boolean[] = [];

      const { spawned, use } = convexAnswering(({ command, args, options }) => {
        existed.push(existsSync(command === "pkill" ? itemAt(args, 2) : tempDirectoryOf(options)));

        return command === "pkill" ? { code: 1 } : { stdout: "done" };
      });

      expect(yield* use(ConvexCli.use((convex) => convex.run(cloud, ["codegen"])))).toBe("done");

      const convex = itemAt(spawned, 0);
      const pkill = itemAt(spawned, 1);
      const tempDir = tempDirectoryOf(convex.options);

      expect(convex.options.env).toMatchObject({ CONVEX_DEPLOYMENT: "dev:huia" });
      expect(pkill).toMatchObject({ command: "pkill", args: ["-TERM", "-f", tempDir] });
      expect(existed).toEqual([true, true]);
      expect(existsSync(tempDir)).toBe(false);
    }),
);

it.live("only changed variables are set, on stdin, with multi-line values set one at a time", () =>
  Effect.gen(function* () {
    const { spawned, use } = convexAnswering(({ args }) =>
      args.includes("list") ? { stdout: "SAME=1\nOLD=before\n" } : {},
    );

    const values = { SAME: "1", OLD: "after", NAME: "'Ann' #1", KEY: "two\nlines" };

    expect(yield* use(ConvexCli.use((convex) => convex.syncEnv(cloud, values)))).toEqual([
      "OLD",
      "NAME",
      "KEY",
    ]);
    expect(convexCalls(spawned)).toEqual([
      { args: ["env", "list", "--include-values"], input: undefined },
      { args: ["env", "set", "--force"], input: `OLD=after\nNAME="'Ann' #1"\n` },
      { args: ["env", "set", "KEY"], input: "two\nlines\n" },
    ]);
  }),
);
