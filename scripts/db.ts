/// <reference types="node" />
import { resetStripeEmulator } from "./emulators/stripe/reset.ts";
import { exitOnError } from "./lib/cli.ts";
import { ensureLocalDeployment, readConvexTarget, runConvex } from "./lib/convex.ts";
import { Result } from "effect";
import { parseJson } from "../shared/json.ts";
import { isRecord } from "./lib/json.ts";

async function main() {
  const command = process.argv[2];

  if (command !== "seed" && command !== "reset") {
    exitOnError("Usage: node scripts/db.ts <seed|reset>");
  }

  const target = readConvexTarget();

  if (target.kind !== "local") {
    exitOnError(
      `db:${command} only runs against a local Convex backend; .env.local targets ${target.deployment}.`,
    );
  }

  const created = Result.getOrThrow(await ensureLocalDeployment(target));

  const run = async (fn: string, push: boolean) =>
    Result.getOrThrow(
      await runConvex(target, ["run", fn, ...(push ? ["--push", "--typecheck", "disable"] : [])]),
    );

  if (command === "reset") {
    await run("dev/seed:reset", !created);
    const emulatorReset = await resetStripeEmulator();

    if (Result.isFailure(emulatorReset)) throw emulatorReset.failure;
    console.log("Local database and Stripe emulator reset.");
  }

  const result = await run("dev/seed:seed", !created && command === "seed");
  const parsed = Result.getOrThrow(parseJson(result));
  const seeded = isRecord(parsed) && parsed.seeded === true;
  console.log(seeded ? "Seeded local database." : "Local database already seeded.");
}

main().catch(exitOnError);
