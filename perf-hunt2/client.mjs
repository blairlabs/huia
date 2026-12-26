import { ConvexHttpClient } from "convex/browser";
import fs from "node:fs";
const cfg = JSON.parse(
  fs.readFileSync(new URL("../.convex/local/default/config.json", import.meta.url)),
);
export const URL_ = `http://127.0.0.1:${cfg.ports.cloud}`;
export function adminClient() {
  const c = new ConvexHttpClient(URL_);
  c.setAdminAuth(cfg.adminKey);
  return c;
}
export function adminAs(identity) {
  const c = new ConvexHttpClient(URL_);
  c.setAdminAuth(cfg.adminKey, identity);
  return c;
}
export function anon() {
  return new ConvexHttpClient(URL_, { skipConvexDeploymentUrlCheck: true });
}
export const EVENT = "md7c20wbnmk27vptxrkd57e80d8mvtgj";
export const OWNER = {
  subject: "k97207p5kz5j8qbhw860ew0r9d8mvb9p",
  issuer: "http://x",
  tokenIdentifier: "http://x|k97207p5kz5j8qbhw860ew0r9d8mvb9p",
};
export function stats(a) {
  const s = [...a].sort((x, y) => x - y);
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return {
    n: s.length,
    p50: +q(0.5).toFixed(2),
    p90: +q(0.9).toFixed(2),
    max: +s[s.length - 1].toFixed(2),
  };
}
