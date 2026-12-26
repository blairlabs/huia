// A websocket ConvexClient behind a TCP proxy we can cut, to see what happens to a scan made while offline.
import net from "node:net";
import { ConvexClient } from "convex/browser";
import fs from "node:fs";
import { adminClient, anon, EVENT, OWNER } from "./client.mjs";
const cfg = JSON.parse(fs.readFileSync("../.convex/local/default/config.json"));
const OFFLINE_MS = +process.argv[2] || 70000;
let online = true;
const socks = new Set();
const proxy = net
  .createServer((c) => {
    if (!online) return c.destroy();
    const u = net.connect(cfg.ports.cloud, "127.0.0.1");
    socks.add(c);
    socks.add(u);
    c.pipe(u);
    u.pipe(c);
    const close = () => {
      c.destroy();
      u.destroy();
      socks.delete(c);
      socks.delete(u);
    };
    c.on("error", close);
    u.on("error", close);
    c.on("close", close);
    u.on("close", close);
  })
  .listen(3879);
const admin = adminClient();
const tickets = await admin.query("zzPerf:ticketTokens", { eventId: EVENT, n: 8000 });
const t = tickets[4000 + Math.floor(Math.random() * 3900)];
const { payload } = await anon().action("ticketActions:issueRollingQrPayload", {
  accessToken: t.accessToken,
});
console.log("payload issued", payload);
const client = new ConvexClient("http://127.0.0.1:3879", { skipConvexDeploymentUrlCheck: true });
client.setAdminAuth(cfg.adminKey, OWNER);
await client.query("events/queries:getPublic", { eventSlug: "kids-coding-club" });
console.log("connected; going offline for", OFFLINE_MS, "ms");
online = false;
for (const s of socks) s.destroy();
const t0 = Date.now();
const p = client.action("ticketActions:issueRollingQrPayload", { accessToken: t.accessToken }).then(
  (r) => console.log(`scan resolved after ${Date.now() - t0} ms`, JSON.stringify(r)),
  (e) =>
    console.log(
      `scan rejected after ${Date.now() - t0} ms:`,
      String(e.data ?? e.message).slice(0, 120),
    ),
);
const tick = setInterval(
  () =>
    console.log(
      `  ${Math.round((Date.now() - t0) / 1000)}s: still pending, connectionState`,
      JSON.stringify(client.connectionState?.() ?? {}).slice(0, 160),
    ),
  10000,
);
await new Promise((r) => setTimeout(r, OFFLINE_MS));
online = true;
console.log("back online");
await p;
clearInterval(tick);
await client.close();
proxy.close();
process.exit(0);
