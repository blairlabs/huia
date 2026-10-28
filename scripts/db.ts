/// <reference types="node" />
// `pnpm db:seed` writes the fixed local dataset (a no-op if already seeded).
// `pnpm db:reset` empties the local database, storage, and Stripe emulator
// state, then seeds it.
// Both work whether or not `pnpm dev` is running, and only against a local
// Convex backend; the Convex functions refuse anywhere else too.
import { resetStripeEmulator } from "./emulators/stripe/reset.ts";
import { ensureLocalDeployment, readConvexTarget, runConvex } from "./lib/convex.ts";

const command = process.argv[2];
if (command !== "seed" && command !== "reset") {
  console.error("Usage: node scripts/db.ts <seed|reset>");
  process.exit(1);
}

const target = readConvexTarget();
if (target.kind !== "local") {
  console.error(
    `db:${command} only runs against a local Convex backend; .env.local targets ${target.deployment}.`,
  );
  process.exit(1);
}

try {
  // The first function call pushes the current code, so this works while
  // `pnpm dev` is not running. A just-created deployment is already current.
  const created = await ensureLocalDeployment(target);
  const run = (fn: string, push: boolean) =>
    runConvex(target, ["run", fn, ...(push ? ["--push", "--typecheck", "disable"] : [])]);
  if (command === "reset") {
    await run("devSeed:reset", !created);
    await resetStripeEmulator();
    console.log("Local database and Stripe emulator reset.");
  }
  const result = await run("devSeed:seed", !created && command === "seed");
  const { seeded } = JSON.parse(result) as { seeded: boolean };
  console.log(seeded ? "Seeded local database." : "Local database already seeded.");
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
}
