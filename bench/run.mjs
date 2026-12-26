// node run.mjs <benchdir> <rounds> <concurrency,..> <modes,..> <n>
import { createRequire } from "node:module"; import { readFileSync } from "node:fs"; import { loadavg } from "node:os";
const [dir, rounds, cs, ms, n] = process.argv.slice(2);
const { ConvexHttpClient } = createRequire(dir + "/package.json")("convex/browser");
const cfg = JSON.parse(readFileSync(dir + "/.convex/local/default/config.json"));
const mk = () => { const c = new ConvexHttpClient(`http://127.0.0.1:${cfg.ports.cloud}`, { logger: false }); c.setAdminAuth(cfg.adminKey); return c; };
const admin = mk(); const N = Number(n); const modes = ms.split(",");
const pct = (a, p) => a.sort((x, y) => x - y)[Math.floor(a.length * p)] | 0;
for (let r = 0; r < Number(rounds); r++) for (const C of cs.split(",").map(Number)) for (let k = 0; k < modes.length; k++) {
  const mode = modes[(k + r) % modes.length];
  const { orgId, events } = await admin.mutation("benchDays:setup", { n: C });
  const errs = {}, lat = []; let i = 0, ok = 0; const t0 = performance.now();
  // each worker owns one event, so the events document is never shared
  await Promise.all(Array.from({ length: C }, async (_, w) => { const c = mk(); while (i < N) { const id = i++; const t = performance.now();
    try { await c.mutation("benchDays:register", { eventId: events[w], mode, key: `${orgId}-${id}` }, { skipQueue: true }); ok++; }
    catch (e) { const m = String(e.message); const tb = m.match(/"(\w+)" table/)?.[1] ?? m.slice(0, 160); errs[tb] = (errs[tb] ?? 0) + 1; }
    lat.push(performance.now() - t); } }));
  const s = (performance.now() - t0) / 1000; const rows = await admin.query("benchDays:totals", { orgId });
  const total = rows.reduce((a, x) => a + x.count, 0);
  console.log(JSON.stringify({ r, C, mode, failPct: +(100 * (N - ok) / N).toFixed(1), errs, tput: +(ok / s).toFixed(1), p50: pct(lat, .5), p90: pct(lat, .9), rows: rows.length, exact: mode === "none" || total === ok, load: +loadavg()[0].toFixed(1) }));
}
