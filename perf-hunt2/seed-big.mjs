import { adminClient, EVENT } from "./client.mjs";
const c = adminClient();
const from = +process.argv[2],
  total = +process.argv[3];
for (let s = from; s < total; s += 200) {
  for (;;) {
    try {
      await c.mutation("zzPerf:bulkRegister", { eventId: EVENT, start: s, count: 200 });
      break;
    } catch (e) {
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
  await new Promise((r) => setTimeout(r, 300));
}
console.log("done");
