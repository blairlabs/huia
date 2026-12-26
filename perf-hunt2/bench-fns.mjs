// Calls hot functions with distinct args (no query cache hits), then reads executionTime from convex logs --jsonl.
import { adminClient, adminAs, anon, EVENT, OWNER, stats } from "./client.mjs";
import fs from "node:fs";
const N = +process.argv[2] || 40;
const admin = adminClient();
const owner = adminAs(OWNER);
const pub = anon();
const tickets = await admin.query("zzPerf:ticketTokens", { eventId: EVENT, n: 4000 });
const off = Math.floor(Math.random() * 3000);
const t0 = Date.now() / 1000;
const wall = {};
async function time(name, fn) {
  const s = performance.now();
  try {
    await fn();
  } catch (e) {
    wall[name + "!err"] = String(e).slice(0, 200);
  }
  (wall[name] ??= []).push(performance.now() - s);
}
const terms = [
  "lily",
  "chen 12",
  "p4321@example.org",
  "grace",
  "aroha ngata",
  "tom",
  "wiremu kumar 99",
  "p77",
];
for (let i = 0; i < N; i++) {
  await time("getPublic", () =>
    pub.query("events/queries:getPublic", {
      eventSlug: "kids-coding-club",
      submissionKey: "nokey" + i + Math.random(),
    }),
  );
  const t = tickets[i];
  await time("getByAccessToken", () =>
    pub.query("tickets:getByAccessToken", { accessToken: t.accessToken }),
  );
  await time("issueRollingQrPayload", () =>
    pub.action("ticketActions:issueRollingQrPayload", { accessToken: t.accessToken }),
  );
  await time("checkInByTicketId", () =>
    owner.mutation("tickets:checkInByTicketId", {
      eventId: EVENT,
      ticketId: tickets[400 + off + i].id,
    }),
  );
  await time("searchForCheckIn", () =>
    owner.query("registrations:searchForCheckIn", {
      eventId: EVENT,
      term: terms[i % terms.length] + " " + "x".repeat(i % 3),
    }),
  );
}
for (const [k, v] of Object.entries(wall))
  console.log("wall", k, Array.isArray(v) ? JSON.stringify(stats(v)) : v);
await new Promise((r) => setTimeout(r, 3000));
const lines = fs
  .readFileSync("logs.jsonl", "utf8")
  .split("\n")
  .filter((l) => l.startsWith("{"))
  .map((l) => JSON.parse(l))
  .filter((l) => l.kind === "Completion" && l.timestamp >= t0);
const by = {};
for (const l of lines) {
  by[l.identifier] ??= { exec: [], user: [], docs: [], bytes: [] };
  const b = by[l.identifier];
  b.exec.push(l.executionTime * 1000);
  b.user.push((l.userExecutionTime ?? 0) * 1000);
  b.docs.push(l.usageStats?.databaseReadDocuments ?? 0);
  b.bytes.push(l.usageStats?.databaseReadBytes ?? 0);
}
for (const [k, b] of Object.entries(by))
  console.log(
    "exec",
    k,
    JSON.stringify({ exec: stats(b.exec), docs: stats(b.docs), readBytes: stats(b.bytes) }),
  );
