/// <reference types="node" />
import { resetStripeEmulator } from "./emulators/stripe/reset.ts";
import { exitOnError } from "./lib/cli.ts";
import { ensureLocalDeployment, readConvexTarget, runConvex } from "./lib/convex.ts";
import { isRecord, parseJson } from "./lib/json.ts";

async function main() {
  const command = process.argv[2];

  if (command !== "seed" && command !== "reset") {
    throw new Error("Usage: node scripts/db.ts <seed|reset>");
  }

  const target = readConvexTarget();

  if (target.kind !== "local") {
    throw new Error(
      `db:${command} only runs against a local Convex backend; .env.local targets ${target.deployment}.`,
    );
  }

  const created = await ensureLocalDeployment(target);

  const run = (fn: string, push: boolean) =>
    runConvex(target, ["run", fn, ...(push ? ["--push", "--typecheck", "disable"] : [])]);

  if (command === "reset") {
    await run("dev/seed:reset", !created);
    await resetStripeEmulator();
    console.log("Local database and Stripe emulator reset.");
  }

  const result = await run("dev/seed:seed", !created && command === "seed");
  const parsed = parseJson(result);
  const seeded = isRecord(parsed) && parsed.seeded === true;
  console.log(seeded ? "Seeded local database." : "Local database already seeded.");
}

main().catch(exitOnError);
