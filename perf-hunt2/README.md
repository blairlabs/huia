# 10WH hunt 2 scratch (not for merge)

Benchmarks against a local anonymous Convex backend. Scripts expect cwd `perf-hunt2/` unless noted.

1. `pnpm install && pnpm db:seed`, then move the backend to free ports: edit `.convex/local/default/config.json` `ports` and `.env.local` URLs (hunt used 3871/3872).
2. `cp perf-hunt2/convex-probes/*.ts convex/` (scratch modules: bulk seed, noop and import-cost probes). Delete them afterwards.
3. `perf-hunt2/up.sh` starts `convex dev` + `convex logs --success --jsonl > perf-hunt2/logs.jsonl` (PIDs in `*.pid`).
4. `node seed-big.mjs 0 10000` adds 10k Registrations + Tickets to `python-for-beginners` (EVENT in client.mjs; update ids/subject for a new seed).
5. `node bench-fns.mjs 40`: executionTime (from logs) of getPublic, getByAccessToken, issueRollingQrPayload, checkInByTicketId, searchForCheckIn.
6. `node bench-imports.mjs 30`: per-call import cost of probe modules (edit `fns`).
7. `ab.sh 40` (from repo root): interleaved after/before of `subpath-imports.patch` (codemod.mjs output: `import { X } from "effect"` -> `import * as X from "effect/X"` in convex/ and shared/). Start in the unpatched state.
8. `node offline-scan.mjs 70000` / `offline-qr.mjs`: scan or QR refresh through a TCP proxy (port 3879) cut for N ms.
9. `node webp.mjs`, `node variants.mjs <photo.jpg path edited in file>`: WebKit vs Chromium canvas encoding.
10. `node_modules/.bin/vitest run perf-hunt2/vt/email-render.test.tsx --environment node --silent=false`.

Raw A/B output: ab-subpath*.txt (laptop load 8-23, noisy; see handoff).
