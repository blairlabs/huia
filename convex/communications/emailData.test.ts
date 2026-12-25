/// <reference types="vite/client" />
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { expect, test } from "vite-plus/test";
import { internal } from "@/convex/_generated/api";
import schema from "@/convex/schema";
import {
  insertEvent,
  insertOrganization,
  insertRegistration,
} from "@/convex/test/huiaFixtures.testHelper";

const modules = import.meta.glob(["/convex/**/*.ts", "!/convex/**/*.test.ts"]);

test("confirmation data carries the organisation refund policy link for the email footer", async () => {
  const t = convexTest(schema, modules);

  const accessToken = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);

    await ctx.db.patch("organizations", organization._id, {
      refundPolicyUrl: "https://example.com/refunds",
      accentColor: "#0e7490",
    });

    const event = await insertEvent(ctx, { orgId: organization._id });
    const { ticket } = await insertRegistration(ctx, { event });

    return ticket.accessToken;
  });

  const data = await t.query(internal.communications.emailData.confirmationData, { accessToken });

  expect(data?.refundPolicyUrl).toBe("https://example.com/refunds");
  expect(data?.brand.name).toBe("Test Organisation");
  expect(data?.brand.accentColor).toBe("#0e7490");
});
