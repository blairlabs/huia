// node listbench.mjs <url> <adminKey> <rounds>: interleaved timing of listPlain vs listForOrgBody (cache-busted).
import { ConvexHttpClient } from "convex/browser";
const [url, key, rounds] = process.argv.slice(2);
const c = new ConvexHttpClient(url); c.setAdminAuth(key);
const names = process.argv[5] ? process.argv[5].split(",") : ["listPlain", "listForOrgBody"];
const t = Object.fromEntries(names.map((n) => [n, []]));
for (let r = 0; r < Number(rounds); r += 1) for (const n of names) { const s = performance.now(); await c.query(`benchCapacity:${n}`, { r: Math.random() }); t[n].push(performance.now() - s); }
const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length * p)].toFixed(1); };
console.log(JSON.stringify(Object.fromEntries(names.map((n) => [n, { median: +q(t[n], 0.5), p90: +q(t[n], 0.9) }]))));
