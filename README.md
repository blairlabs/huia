# 10WH #1018 measurement tools

Scripts used to measure the dashboard auth waterfall for PR #1018. Nothing here is product code.

- `h2proxy.cjs <listen> <target> <dir>`: HTTP/2 + TLS + brotli proxy in front of `vp preview` (stands in for Cloudflare). Needs `key.pem`/`cert.pem` in `<dir>`: `openssl req -x509 -newkey rsa:2048 -nodes -keyout key.pem -out cert.pem -days 2 -subj /CN=localhost`.
- `delay.cjs <listen> <target> <ms>`: adds a fixed delay to every Worker→Convex-site request (point a preview's `VITE_CONVEX_SITE_URL` at it).
- `signin.cjs <name> <state.json>`: signs in on the dev server (`pnpm dev`, app on 3001) through the local OIDC picker and saves cookies. Never commit the state file.
- `measure-auth.cjs`: Playwright, cold context per run, alternates variants. Env: `PWC` (path to playwright-core), `BASES=name=https://localhost:PORT,...`, `URLS`, `RUNS`, `PROFILES` (`slow4g_cpu4`, `slow3g_cpu6`, `fast`), `STORAGE`, `SEL` (content selector, default `h1`). Prints TTFB, hydration, content, FCP, LCP and the `/api/auth/*` timeline.
- `signout.cjs`: two dashboard tabs on the dev server; sign out in one, watch the other.
- `expiry.cjs`: needs the dev deployment's Convex JWT set to 60 s temporarily (`jwt.expirationSeconds: 60` in `convex/auth.ts`, not committed). Checks refresh in an open tab and recovery from an expired embedded token.

Preview per variant (build copied to `.perf/dist-<name>` inside a worktree so node_modules resolve):
`VITE_APP_URL=https://localhost:<proxy port> VITE_CONVEX_URL=http://127.0.0.1:3214 VITE_CONVEX_SITE_URL=http://127.0.0.1:4731 vp preview --port <port> --strictPort --bypass-lock --outDir .perf/dist-<name>`

Results: `ab-v2.txt` (main / v1 = PR head 99ae6287 / v2 = streamed token without `initialAuthTokenReuse`, 5 runs each, complete). `ab-v3.txt` (main / v1 / v3 = streamed token with `initialAuthTokenReuse`, stopped after 19 runs, partial).
