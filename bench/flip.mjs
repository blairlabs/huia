// node flip.mjs <url> <adminKey> <registrants> <concurrency> <flipAfterMs> <headroom>
// An unlimited Event takes a burst of real completeRegistration calls; mid-burst its Capacity is set to (seats taken + headroom)
// the way events.edit.update does. Registrations in flight under unlimited Capacity must not slip past the new limit.
import { ConvexHttpClient } from "convex/browser";
const [url, key, nArg, cArg, flipArg, headArg] = process.argv.slice(2);
const N = Number(nArg), C = Number(cArg), FLIP = Number(flipArg), HEAD = Number(headArg);
const client = () => { const c = new ConvexHttpClient(url); c.setAdminAuth(key); return c; };
const admin = client();
const { eventId, slug, people } = await admin.mutation("benchCapacity:setup", { capacity: 0, paid: false, n: N });
const outcomes = {}; const tally = (k) => (outcomes[k] = (outcomes[k] ?? 0) + 1);
let capacity = null; let violations = 0; let samples = 0; let running = true;
const sampler = (async () => { const c = client(); while (running) { try { const v = await c.query("benchCapacity:verify", { eventId }); samples += 1; const s = (o) => JSON.stringify(Object.fromEntries(Object.entries(o).sort())); if (s(v.counted) !== s(v.truth) || (v.capacity > 0 && v.truth.registeredCount + v.truth.heldCount > v.capacity)) { violations += 1; console.log("VIOLATION", JSON.stringify(v)); } } catch {} await new Promise((r) => setTimeout(r, 30)); } })();
setTimeout(async () => { for (let a = 0; a < 20 && capacity === null; a += 1) { try { capacity = await admin.mutation("benchCapacity:limitCapacity", { eventId, headroom: HEAD }); } catch { tally("flip-retry"); } } }, FLIP);
let i = 0;
await Promise.all(Array.from({ length: C }, async () => { const c = client(); while (i < people.length) { const p = people[i++]; for (let attempt = 0; attempt < 8; attempt += 1) { try { const o = await c.mutation("registrations:completeRegistration", { eventSlug: slug, verificationCode: "246810", verificationRequest: p.request, allowlistRevision: null, attendeeName: "Flip", attendeeEmail: p.email, answers: {} }); tally(o.kind); break; } catch { if (attempt === 7) tally("gave-up"); await new Promise((r) => setTimeout(r, 30 * 2 ** attempt * Math.random())); } } } }));
await new Promise((r) => setTimeout(r, 500)); running = false; await sampler;
const final = await admin.query("benchCapacity:verify", { eventId });
console.log(JSON.stringify({ registrants: N, concurrency: C, flipAfterMs: FLIP, capacitySetTo: capacity, outcomes, finalRegistered: final.truth.registeredCount, countedMatches: JSON.stringify(Object.entries(final.counted).sort()) === JSON.stringify(Object.entries(final.truth).sort()), overCapacity: final.truth.registeredCount > (capacity ?? Infinity), samples, violations }));
