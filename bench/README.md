# #1008 scratch tools: never merge

Use a separate copy of the repo on disk, not in `/tmp` (tmpfs here, so it uses RAM).

1. In the copy: `git apply bench/variants.patch`, `cp bench/benchDays.ts.txt convex/benchDays.ts`, `pnpm install --frozen-lockfile`.
2. `CONVEX_AGENT_MODE=anonymous npx convex dev --typecheck disable --tail-logs disable --local-cloud-port 3410 --local-site-port 3411`. Stop it with SIGINT.
3. `node bench/run.mjs <copy> <rounds> 16 base,s16,s8,none 100`

All variants run on one backend, picked per call, with the order rotated each round: `base` (one row a day), `s16`, `s8`, and `none` (no count write, the floor from everything else). Each worker owns one event. `errs` groups failures by the table named in the conflict. `exact` checks the rows sum to the successful registrations.

Exactness: `cp bench/fuzzDays.test.ts.txt convex/fuzzDays.test.ts`, then `pnpm exec vp test run convex/fuzzDays.test.ts`.

## Results so far (tsuzuri, 8 cores, load 24-27, swap in use)

Concurrency 1, 100 registrations, one round; the run then hit its 100 s limit, so there are no concurrency 16 or `none` results. These show no benefit either way.

| variant | failed | per second | p50 | p90 | rows | exact |
|---|---|---|---|---|---|---|
| base | 0% | 6.6 | 143 ms | 207 ms | 1 | yes |
| s16 | 0% | 5.6 | 163 ms | 313 ms | 16 | yes |
| s8 | 0% | 5.6 | 153 ms | 306 ms | 8 | yes |
