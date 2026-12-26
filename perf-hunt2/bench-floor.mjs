import { adminClient, anon, stats } from "./client.mjs";
import fs from "node:fs";
const N = +process.argv[2] || 40;
const admin = adminClient();
const pub = anon();
const t0 = Date.now() / 1000;
for (let i = 0; i < N; i++) {
  await admin.query("zzPerf:noop", { i: i + Math.random() });
  await admin.query("zzPerf:readThree", { i: i + Math.random(), slug: "kids-coding-club" });
  await pub.query("events/queries:getPublic", {
    eventSlug: "kids-coding-club",
    submissionKey: "nokey" + i + Math.random(),
  });
  await pub.query("organizations:getPublic", {}).catch(() => {});
}
await new Promise((r) => setTimeout(r, 3000));
const lines = fs
  .readFileSync("logs.jsonl", "utf8")
  .split("\n")
  .filter((l) => l.startsWith("{"))
  .map((l) => JSON.parse(l))
  .filter((l) => l.kind === "Completion" && l.timestamp >= t0);
const by = {};
for (const l of lines) {
  by[l.identifier] ??= { exec: [], user: [] };
  by[l.identifier].exec.push(l.executionTime * 1000);
  by[l.identifier].user.push((l.userExecutionTime ?? 0) * 1000);
}
for (const [k, b] of Object.entries(by))
  console.log(k, JSON.stringify({ exec: stats(b.exec), user: stats(b.user) }));
