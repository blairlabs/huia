// node capacity.mjs <url> <adminKey> <capacities comma> <registrants> <concurrency> [retries]
// No-oversell run: real completeRegistration (free) and checkouts prepare (paid holds), holds lapsing and swept mid-run,
// random holds paid, a sampler checking counts == recount and registered + held <= capacity every 50 ms.
import { ConvexHttpClient } from "convex/browser";
import { randomUUID } from "node:crypto";
const [url, key, caps, nArg, cArg, rArg] = process.argv.slice(2);
const N = Number(nArg), C = Number(cArg), RETRIES = Number(rArg ?? 5);
const client = () => { const c = new ConvexHttpClient(url); c.setAdminAuth(key); return c; };
const admin = client();
const errs = {};
const note = (e) => { const m = String(e?.message ?? e); const k = m.includes("OptimisticConcurrency") || m.includes("changed while this mutation") ? "OCC" : m.includes("timed out") || m.includes("Timeout") ? "timeout" : m.slice(0, 80); errs[k] = (errs[k] ?? 0) + 1; };
async function pool(items, conc, fn) { let i = 0; await Promise.all(Array.from({ length: conc }, async () => { const c = client(); while (i < items.length) { const it = items[i++]; await fn(c, it); } })); }
let violations = 0, samples = 0;
function check(v, label) {
  samples += 1;
  const bad = (v.capacity > 0 && v.counted.registeredCount + v.counted.heldCount > v.capacity) || JSON.stringify(v.counted) !== JSON.stringify(v.truth) || (v.capacity > 0 && v.truth.registeredCount + v.truth.heldCount > v.capacity);
  if (bad) { violations += 1; console.log("VIOLATION", label, JSON.stringify(v)); }
}
const sortKeys = (o) => Object.fromEntries(Object.entries(o).sort());
for (const cap of caps.split(",").map(Number)) {
  for (const paid of cap > 0 ? [false, true] : [false]) {
    for (const k in errs) delete errs[k];
    violations = 0; samples = 0;
    const { eventId, slug, people } = await admin.mutation("benchCapacity:setup", { capacity: cap, paid, n: N });
    const outcomes = {};
    const tally = (k) => (outcomes[k] = (outcomes[k] ?? 0) + 1);
    let running = true;
    const fix = (v) => ({ ...v, counted: sortKeys(v.counted), truth: sortKeys(v.truth) });
    const sampler = (async () => { const c = client(); while (running) { try { check(fix(await c.query("benchCapacity:verify", { eventId })), "mid-run"); } catch (e) { note(e); } await new Promise((r) => setTimeout(r, 50)); } })();
    const expirer = paid ? (async () => { const c = client(); while (running) { try { await c.mutation("benchCapacity:shortenHolds", { eventId, ms: 300, fraction: 0.3 }); await new Promise((r) => setTimeout(r, 150)); await c.mutation("checkouts/lifecycle:sweepExpired", {}); tally("sweep"); } catch (e) { note(e); } await new Promise((r) => setTimeout(r, 100)); } })() : null;
    const payer = paid ? (async () => { const c = client(); while (running) { try { const ids = await c.query("benchCapacity:pendingIds", { eventId }); const id = ids[Math.floor(Math.random() * ids.length)]; if (id) { const sid = `cs_${id}`; await c.mutation("checkouts/lifecycle:attachSession", { checkoutId: id, stripeSessionId: sid }); const o = await c.mutation("checkouts/lifecycle:complete", { stripeSessionId: sid }); tally(`complete:${o.kind}`); } } catch (e) { note(e); } await new Promise((r) => setTimeout(r, 40)); } })() : null;
    const t0 = Date.now();
    await pool(people, C, async (c, p) => {
      for (let attempt = 0; attempt <= RETRIES; attempt += 1) try {
        const common = { eventSlug: slug, verificationCode: "246810", verificationRequest: p.request, allowlistRevision: null };
        const o = paid
          ? await c.mutation("checkouts/lifecycle:prepare", { ...common, attendeeName: "Cap Bench", attendeeEmail: p.email, answers: {}, submissionKey: randomUUID() })
          : await c.mutation("registrations:completeRegistration", { ...common, attendeeName: "Cap Bench", attendeeEmail: p.email, answers: {} });
        tally(o.kind);
        if (attempt > 0) tally("retried-ok");
        break;
      } catch (e) { note(e); if (attempt === RETRIES) tally("gave-up"); await new Promise((r) => setTimeout(r, 50 * 2 ** attempt * Math.random())); }
    });
    await new Promise((r) => setTimeout(r, 1500));
    running = false;
    await Promise.all([sampler, expirer, payer].filter(Boolean));
    const final = fix(await admin.query("benchCapacity:verify", { eventId }));
    check(final, "final");
    console.log(JSON.stringify({ capacity: cap, paid, registrants: N, concurrency: C, ms: Date.now() - t0, outcomes, errors: errs, final, samples, violations }));
  }
}
