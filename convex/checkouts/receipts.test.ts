/// <reference types="vite/client" />
import { createServer } from "node:http";
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { z } from "zod";
import { api, internal } from "@/convex/_generated/api";
import { captureLogLines } from "@/convex/lib/log.testHelper";
import schema from "@/convex/schema";
import {
  insertAdmin,
  insertEvent,
  insertOrganization,
  insertRegistration,
} from "@/convex/test/huiaFixtures";
import type { TestConvexApp } from "@/convex/test/huiaFixtures";

const modules = import.meta.glob(["/convex/**/*.ts", "!/convex/**/*.test.ts"]);

afterEach(() => {
  vi.unstubAllEnvs();
});

async function insertPaidTicket(
  t: TestConvexApp,
  checkout: { amountCents: number; stripePaymentIntentId?: string },
) {
  return await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);
    const otherOrganization = await insertOrganization(ctx);
    const admin = await insertAdmin(ctx, organization._id);

    const event = await insertEvent(ctx, {
      orgId: organization._id,
      ticketPriceCents: checkout.amountCents,
    });

    const { registration, ticket } = await insertRegistration(ctx, { event });
    const now = Date.now();

    const checkoutId = await ctx.db.insert("checkoutSessions", {
      eventId: event._id,
      attendeeName: registration.attendeeName,
      attendeeEmail: registration.attendeeEmail,
      fieldValues: {},
      amountCents: checkout.amountCents,
      searchText: "",
      status: "completed",
      detail: {
        kind: "completed",
        registrationId: registration._id,
        completedAt: now,
        ticketHandoffOpen: false,
      },
      stripePaymentIntentId: checkout.stripePaymentIntentId,
      submissionKey: "receipt_test",
      stripeExpiresAt: Math.floor(now / 1_000),
      expiresAt: now,
      updatedAt: now,
    });

    return {
      accessToken: ticket.accessToken,
      adminSubject: admin.user.subject,
      registrationId: registration._id,
      checkoutId,
      otherOrgId: otherOrganization._id,
    };
  });
}

function receiptRejection(message: string) {
  return { name: "ConvexError", data: message };
}

test("free or incomplete checkouts return no receipt without needing Stripe", async () => {
  vi.stubEnv("STRIPE_SECRET_KEY", "");
  const t = convexTest(schema, modules);
  const free = await insertPaidTicket(t, { amountCents: 0, stripePaymentIntentId: "pi_free" });
  const unpaid = await insertPaidTicket(t, { amountCents: 2_500 });

  await expect(
    t.action(api.checkouts.receipts.receiptUrlForTicket, { accessToken: free.accessToken }),
  ).resolves.toBeNull();
  await expect(
    t.action(api.checkouts.receipts.receiptUrlForTicket, { accessToken: unpaid.accessToken }),
  ).resolves.toBeNull();
});

test("a paid receipt without Stripe configured reports that Stripe is not configured", async () => {
  vi.stubEnv("STRIPE_SECRET_KEY", "");
  const t = convexTest(schema, modules);
  const paid = await insertPaidTicket(t, { amountCents: 2_500, stripePaymentIntentId: "pi_paid" });

  await expect(
    t.action(api.checkouts.receipts.receiptUrlForTicket, { accessToken: paid.accessToken }),
  ).rejects.toMatchObject(receiptRejection("Stripe is not configured. Contact the organisation."));
});

test("Stripe failures reach Ticket holders and Admins as receipt messages with their own way forward", async () => {
  const server = createServer((request, response) => {
    const unavailable = request.url?.includes("pi_down") ?? false;

    response.writeHead(unavailable ? 503 : 404, {
      "content-type": "application/json",
      "stripe-should-retry": "false",
    });
    response.end(
      JSON.stringify({
        error: unavailable
          ? { type: "api_error", message: "Try again later" }
          : { type: "invalid_request_error", code: "resource_missing", message: "No such object" },
      }),
    );
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const { port } = z.object({ port: z.number() }).parse(server.address());

  vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  vi.stubEnv("STRIPE_API_BASE_URL", `http://127.0.0.1:${port}`);
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_fixture");

  try {
    const t = convexTest(schema, modules);

    const missing = await insertPaidTicket(t, {
      amountCents: 2_500,
      stripePaymentIntentId: "pi_missing",
    });

    const down = await insertPaidTicket(t, {
      amountCents: 2_500,
      stripePaymentIntentId: "pi_down",
    });

    const logs = captureLogLines();

    await expect(
      t.action(api.checkouts.receipts.receiptUrlForTicket, { accessToken: missing.accessToken }),
    ).rejects.toMatchObject(
      receiptRejection(
        "Stripe could not provide this payment's receipt. Check your email for a Stripe receipt if you received one, or contact the organisation.",
      ),
    );
    await expect(
      t
        .withIdentity({ subject: missing.adminSubject })
        .action(api.checkouts.receipts.receiptUrlForPayment, { checkoutId: missing.checkoutId }),
    ).rejects.toMatchObject(
      receiptRejection(
        "Stripe could not provide this payment's receipt. Use Open in Stripe to view the payment in Stripe.",
      ),
    );
    await expect(
      t.action(api.checkouts.receipts.receiptUrlForTicket, { accessToken: down.accessToken }),
    ).rejects.toMatchObject(
      receiptRejection("Stripe is unavailable right now. Try again shortly."),
    );
    expect(logs().map(({ message, resourceId }) => ({ message, resourceId }))).toEqual(
      ["pi_missing", "pi_missing", "pi_down"].map((resourceId) => ({
        message: "Could not load a Stripe receipt",
        resourceId,
      })),
    );
  } finally {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  }
});

test("receipt data is scoped to the owning organisation", async () => {
  const t = convexTest(schema, modules);

  const { registrationId, checkoutId, otherOrgId } = await insertPaidTicket(t, {
    amountCents: 2_500,
    stripePaymentIntentId: "pi_test",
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
