import { expect, test } from "vite-plus/test";
import { disputeRoutes } from "./disputes.ts";

test("the dispute route fails loudly when its pattern admits a status the schema rejects", async () => {
  const route = disputeRoutes.find((candidate) => candidate.method === "POST");

  await expect(
    Promise.resolve().then(() =>
      route?.handler(
        {
          method: "POST",
          path: "/checkout/cs_1/dispute/bogus",
          query: {},
          body: {},
          headers: {},
          origin: "http://127.0.0.1",
        },
        ["cs_1", "bogus"],
      ),
    ),
  ).rejects.toThrow("Dispute route pattern accepted a status the schema rejects");
});
