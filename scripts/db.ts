/// <reference types="node" />
import { resetStripeEmulator } from "./emulators/stripe/reset.ts";
import { exitOnError } from "./lib/cli.ts";
import { readConvexTarget } from "./lib/convex.ts";
import { ConvexCli, convexCliLayer, ensureLocalDeployment } from "./lib/convexCli.ts";
import { Effect, Result } from "effect";
import { parseJson } from "../shared/json.ts";
import { isRecord } from "./lib/json.ts";
import { runScriptEffect } from "./lib/runScriptEffect.ts";

async function main() {
  const command = process.argv[2];

  if (command !== "seed" && command !== "reset") {
    exitOnError("Usage: node scripts/db.ts <seed|reset>");
  }

  const target = Result.getOrThrow(await runScriptEffect(readConvexTarget()));

  if (target.kind !== "local") {
    exitOnError(
      `db:${command} only runs against a local Convex backend; .env.local targets ${target.deployment}.`,
    );
  }

  const created = await runScriptEffect(
    ensureLocalDeployment(target).pipe(Effect.provide(convexCliLayer)),
  );

  if (Result.isFailure(created)) return exitOnError(created.failure);

  const run = (fn: string, push: boolean) =>
    runScriptEffect(
      Effect.flatMap(ConvexCli, (convex) =>
        convex.run(target, ["run", fn, ...(push ? ["--push", "--typecheck", "disable"] : [])]),
      ).pipe(Effect.provide(convexCliLayer)),
    );

  if (command === "reset") {
    const reset = await run("dev/seed:reset", !created.success);

    if (Result.isFailure(reset)) return exitOnError(reset.failure);
    const emulatorReset = await resetStripeEmulator();

    if (Result.isFailure(emulatorReset)) return exitOnError(emulatorReset.failure);
    console.log("Local database and Stripe emulator reset.");
  }

  const result = await run("dev/seed:seed", !created.success && command === "seed");

  if (Result.isFailure(result)) return exitOnError(result.failure);
  const parsed = parseJson(result.success);

  if (Result.isFailure(parsed)) {
    return exitOnError(`dev/seed:seed printed output that is not JSON. ${parsed.failure.message}`);
  }

  const seeded = isRecord(parsed.success) && parsed.success.seeded === true;
  console.log(seeded ? "Seeded local database." : "Local database already seeded.");
}

main().catch(exitOnError);
