# 10WH #1021 measurement tools

Scripts and raw results for the follow-up to PR #1021 (lazy registration and waitlist forms). Nothing here is product code. `ab.sh` and `serve.sh` hard-code the worktree path `/Users/jamesblair/Projects/huia/.claude/worktrees/agent-ac72a4c802f410609/.perf`; edit `W`/`P` at their top.

## Setup (once per machine)
1. `pnpm install`, `pnpm dev` (local Convex backend + app on :3000), `pnpm db:seed`.
2. Clear coordinates on kids-coding-club if a map shows (it must not, or the map adds ~380 KB).
3. Builds: `VITE_APP_URL=https://localhost:4655 pnpm build`, then copy `dist` to `.perf/dist-<name>` (base = main, B2 = PR head 2294c687, B3 = handoff/1021-registration-form).
4. TLS cert for the proxy: `openssl req -x509 -newkey rsa:2048 -nodes -keyout key.pem -out cert.pem -days 30 -subj /CN=localhost`.
5. `./serve.sh .perf/dist-<name>` (vp preview on :4455, kills only PIDs it recorded), `node h2proxy.cjs 4655 4455 .` (HTTP/2 + TLS + brotli q11, stands in for Cloudflare).

## Scripts
- `regtest.cjs MODE` (Chromium + CDP throttling; env PROFILE=slow3g_cpu6|slow4g_cpu4, WAIT, HINT, HINTFILE, LABEL):
  - `click`: hydrated = Register button has React props; clickToForm = press -> email input hydrated and visible; focus after.
  - `register`: /events/kids-coding-club/register, hydrated (h1) and formReady (email input).
  - `waitlist`: /events/midwinter-dinner, same.
  - `drop`: offline right after hydration, press Register, expect error, online, press Try again/Reload.
  - `HINT=modulepreload|preloadlow|prefetch` injects hints for HINTFILE urls into the HTML (experiment only).
- `ab.sh <tag> <rounds> <builds...>`: interleaved rounds of the regtest modes; warms the proxy brotli cache first; appends to `results-<tag>.txt`.
- `chunks.cjs <dist> <chunkPrefix> [routeId]`: static-import closure of a chunk minus the route's manifest preloads.
- `wf.cjs <path>`: JS request waterfall on slow 3G.
- `imptest.cjs`, `imptest2.cjs`: does a failed dynamic `import()` retry in chromium/firefox/webkit (standalone server on :4877/:4878).
- `xbrowser.cjs`: the same against the app in all three engines (env ENTRY=/assets/registration-form-*.js, DEP=/assets/phone-*.js from `chunks.cjs`). Not run yet.
- `signin.cjs "Olivia Owner" state.json`: dev sign-in picker, for the Convex token if you need to edit seed data (state.json is a session secret: don't commit it).

Profiles: slow 3G = 400 ms RTT, 400 kbps, CPU 6x. Slow 4G = 150 ms, 1.6 Mbps, CPU 4x. Images under /api/storage are blocked.
