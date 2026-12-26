# 10WH #1014 benchmark tools (scratch, never merge)

Tools for measuring `eventRegistrationCounts` on a **local** Convex backend. They are for the
follow-up on #1014 (branch `handoff/1014-registration-counts`). Nothing here is app code.

## Files

- `benchCapacity.ts`: the bench Convex module template. It holds two placeholders,
  `SHARDED` and `LIST_COUNTS`.
- `module.before.ts.txt` and `module.after.ts.txt`: the module with the placeholders filled in,
  for the PR head (`af04e042`, one counts row per Event) and the handoff code (sharded rows).
  Copy one to `convex/benchCapacity.ts` in the bench worktree.
- `switch.sh before|after`: clears `eventRegistrationCounts` (the schema differs between the
  versions), puts the bench worktree's code at `af04e042` (before) or rsyncs this worktree's
  `convex/` and `shared/` (after), applies `pr1008.patch`, copies in the bench module, and waits
  for `convex dev` to push.
- `pr1008.patch`: #1008's sharded `registrationDays`, applied to **both** versions. Without it,
  the org-wide daily rollup row hides same-Event conflicts (see `results-no1008.md`).
- `round.sh <label>`: runs `conflicts.mjs` (200 registrants via the `completeRegistration`
  mutation, no retries; concurrency 8 and 16; capacity 0 and 100000), then seeds 510 Events and
  runs `listbench.mjs`.
- `round-action.sh <label>`: the public `registrations:register` action end to end, 16 at once,
  capacity 0 and 100000. This covers the client-visible failure rate, including the new
  write-conflict retry.
- `capacity.mjs <url> <key> <caps> <n> <conc> [retries]`: the no-oversell run. It uses real
  `completeRegistration` (free) and `checkouts/lifecycle:prepare` (paid holds). Holds lapse and
  are swept mid-run, random holds are paid, and a sampler checks counts == recount and
  registered + held ≤ capacity every 50 ms.
- `flip.mjs <url> <key> <n> <conc> <flipAfterMs> <headroom>`: an unlimited Event takes a burst
  of registrations. Mid-burst, Capacity is set to the seats taken plus the headroom, the way
  `events.edit.update` does. **Written but never run.**
- `listbench.mjs <url> <key> <rounds> [names]`: interleaved, cache-busted timing of bench list
  queries.
- `results.md` and `results-no1008.md`: raw output, with time and load average per round.

The bench paths in the scripts (`W=`, `B=`) point at the original laptop's worktrees. Edit them.

## Running

1. Create a bench worktree at the PR head, symlink `node_modules`, and copy in
   `module.before.ts.txt` as `convex/benchCapacity.ts`.
2. Start the local backend in it: `CONVEX_AGENT_MODE=anonymous node node_modules/convex/bin/main.js
   dev --tail-logs disable > dev.log 2>&1 &`, and record the PID.
3. Run `node node_modules/convex/bin/main.js env set STRIPE_SECRET_KEY sk_test_bench`. The paid
   path refuses to run without it; no call reaches Stripe.
4. The scripts read the admin key at run time from `.convex/local/default/config.json`. Never
   commit that file.
5. Alternate the versions: `switch.sh before`, `round.sh "before run 1"`, `switch.sh after`,
   `round.sh "after run 1"`, and so on. Record the load average; the laptop runs were at 6–24.
6. Stop the backend by its own PID with SIGINT. Never use `pkill -f`: other agents run backends
   on the same machine.
