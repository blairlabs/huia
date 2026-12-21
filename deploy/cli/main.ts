import { BunRuntime, BunServices } from "@effect/platform-bun";
import { Effect, Layer } from "effect";
import { runHuia } from "./cli.ts";
import { convexCliLayer } from "./convex-cli.ts";
import { dockerLayer } from "./docker.ts";

BunRuntime.runMain(
  runHuia.pipe(Effect.provide(Layer.mergeAll(BunServices.layer, dockerLayer, convexCliLayer))),
);
