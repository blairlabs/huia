import { BunRuntime, BunServices } from "@effect/platform-bun";
import { Effect } from "effect";
import { runHuia } from "./cli.ts";

BunRuntime.runMain(runHuia.pipe(Effect.provide(BunServices.layer)));
