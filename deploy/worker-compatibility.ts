/**
 * The Workers runtime behaviour Huia is built and tested against, for the deployed Worker and for
 * `pnpm check:worker`. From this date the runtime has Node's APIs, and puts the Worker's settings in
 * `process.env`. The flag is one Alchemy adds to every Worker it deploys.
 */
export const WORKER_COMPATIBILITY = {
  date: "2026-11-17",
  flags: ["new_module_registry"],
};
