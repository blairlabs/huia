import { adminClient, stats } from "./client.mjs";
import fs from "node:fs";
const N = +process.argv[2] || 30;
const admin = adminClient();
const fns = [
  "zzPerf:noop",
  "zzPZod:noop",
  "zzPData:noop",
  "zzPResultS:noop",
  "zzPTEvents:noop",
  "zzPTComm:noop",
  "zzPTBadges:noop",
  "zzPResend:noop",
  "zzPSchema:noop",
  "zzPTickets:noop",
];
const t0 = Date.now() / 1000;
for (let i = 0; i < N; i++)
  for (const f of fns)
    await admin
      .query(
        f,
        f.includes("resolve")
          ? { accessToken: "nope" + i + Math.random() }
          : { i: i + Math.random() },
      )
      .catch((e) => console.log(f, String(e).slice(0, 120)));
await new Promise((r) => setTimeout(r, 3000));
const lines = fs
  .readFileSync("logs.jsonl", "utf8")
  .split("\n")
  .filter((l) => l.startsWith("{"))
  .map((l) => JSON.parse(l))
  .filter((l) => l.kind === "Completion" && l.timestamp >= t0);
const by = {};
for (const l of lines) (by[l.identifier] ??= []).push(l.executionTime * 1000);
for (const f of fns) console.log(f.padEnd(48), JSON.stringify(stats(by[f] ?? [0])));
