// node conflicts.mjs <url> <adminKey> <capacity> <registrants> <concurrency>
// Same-Event registration conflicts: N real completeRegistration calls at concurrency C, no retries;
// failures grouped by the table named in the OCC message.
import { ConvexHttpClient } from "convex/browser";
const [url, key, capArg, nArg, cArg] = process.argv.slice(2);
const cap = Number(capArg), N = Number(nArg), C = Number(cArg);
const client = () => { const c = new ConvexHttpClient(url); c.setAdminAuth(key); return c; };
const admin = client();
const { slug, people } = await admin.mutation("benchCapacity:setup", { capacity: cap, paid: false, n: N });
const byTable = {}; const outcomes = {}; const lat = [];
let i = 0;
const t0 = Date.now();
await Promise.all(Array.from({ length: C }, async () => { const c = client(); while (i < people.length) { const p = people[i++]; const s = performance.now(); try { const o = process.env.ACTION ? await c.action("registrations:register", { eventSlug: slug, verificationCode: "246810", verificationRequest: p.request, attendeeName: "Conflict Bench", attendeeEmail: p.email, answers: {} }) : await c.mutation("registrations:completeRegistration", { eventSlug: slug, verificationCode: "246810", verificationRequest: p.request, allowlistRevision: null, attendeeName: "Conflict Bench", attendeeEmail: p.email, answers: {} }); outcomes[o.kind] = (outcomes[o.kind] ?? 0) + 1; } catch (e) { const m = String(e?.message ?? e); const t = m.includes("Lots of people are registering") ? "busy message (ConvexError)" : m.match(/([A-Za-z_]+)\\?" table/)?.[1] ?? (m.includes("changed while") ? "?" : m.replace(/\[Request ID: [a-f0-9]+\] /, "").slice(0, 400)); byTable[t] = (byTable[t] ?? 0) + 1; } lat.push(performance.now() - s); } }));
lat.sort((a, b) => a - b);
const failed = Object.values(byTable).reduce((a, b) => a + b, 0);
console.log(JSON.stringify({ via: process.env.ACTION ? "public action" : "mutation", capacity: cap, registrants: N, concurrency: C, failed, failedPct: +(100 * failed / N).toFixed(1), byTable, outcomes, p50: Math.round(lat[lat.length >> 1]), p90: Math.round(lat[Math.floor(lat.length * 0.9)]), perSec: +(N / ((Date.now() - t0) / 1000)).toFixed(1) }));
