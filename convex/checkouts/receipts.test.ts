/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test, vi } from "vite-plus/test";
import { internal } from "@/convex/_generated/api";
import { checkoutReceiptUrl, type ReceiptStripe } from "@/convex/checkouts/receipts";
import schema from "@/convex/schema";
import { insertEvent, insertOrganization, insertRegistration } from "@/convex/test/huiaFixtures";

const modules = import.meta.glob(["/convex/**/*.ts", "!/convex/**/*.test.ts"]);

function stripeReturning(receiptUrl: string | null): ReceiptStripe {
  return {
    retrievePaymentIntent: () =>
      Promise.resolve({
        latest_charge: receiptUrl ? { receipt_url: receiptUrl } : null,
      }),
  };
}

test("a paid checkout returns the charge receipt URL", async () => {
  const stripe = stripeReturning("https://pay.stripe.com/receipts/test");

  await expect(
    checkoutReceiptUrl(stripe, { amountCents: 2_500, stripePaymentIntentId: "pi_test" }),
  ).resolves.toBe("https://pay.stripe.com/receipts/test");
});

test("free or incomplete checkouts do not ask Stripe for a receipt", async () => {
  const retrievePaymentIntent = vi.fn<ReceiptStripe["retrievePaymentIntent"]>();
  const stripe: ReceiptStripe = { retrievePaymentIntent };

  await expect(
    checkoutReceiptUrl(stripe, { amountCents: 0, stripePaymentIntentId: "pi_test" }),
  ).resolves.toBeNull();
  await expect(
    checkoutReceiptUrl(stripe, { amountCents: 2_500, stripePaymentIntentId: null }),
  ).resolves.toBeNull();
  expect(retrievePaymentIntent).not.toHaveBeenCalled();
});

test("receipt data is scoped to the owning organisation", async () => {
  const t = convexTest(schema, modules);

  const { registrationId, checkoutId, otherOrgId } = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);
    const otherOrganization = await insertOrganization(ctx);
    const event = await insertEvent(ctx, { orgId: organization._id, ticketPriceCents: 2_500 });
    const { registration } = await insertRegistration(ctx, { event });
    const now = Date.now();

    const insertedCheckoutId = await ctx.db.insert("checkoutSessions", {
      eventId: event._id,
      attendeeName: registration.attendeeName,
      attendeeEmail: registration.attendeeEmail,
      fieldValues: {},
      amountCents: 2_500,
      searchText: "",
      status: "completed",
      detail: {
        kind: "completed",
        registrationId: registration._id,
        completedAt: now,
        ticketHandoffOpen: false,
      },
      stripePaymentIntentId: "pi_test",
      submissionKey: "receipt_test",
      stripeExpiresAt: Math.floor(now / 1_000),
      expiresAt: now,
      updatedAt: now,
    });

    return {
      registrationId: registration._id,
      checkoutId: insertedCheckoutId,
      otherOrgId: otherOrganization._id,
    };
  });

  await expect(
    t.query(internal.checkouts.receiptData.byRegistration, { registrationId }),
  ).resolves.toEqual({ amountCents: 2_500, stripePaymentIntentId: "pi_test" });
  await expect(
    t.query(internal.checkouts.receiptData.forOrgCheckout, {
      orgId: otherOrgId,
      checkoutId,
    }),
  ).resolves.toBeNull();
});
