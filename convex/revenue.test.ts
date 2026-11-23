/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { api, internal } from "@/convex/_generated/api";
import schema from "@/convex/schema";
import {
  insertAdmin,
  insertDiscountCode,
  insertEvent,
  insertHelper,
  insertOrganization,
  insertRegistration,
  nextSubmissionKey,
  prepareVerified,
  type TestConvexApp,
} from "@/convex/test/huiaFixtures";

const modules = import.meta.glob(["/convex/**/*.ts", "!/convex/**/*.test.ts"]);

beforeEach(() => {
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_fixture");
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-23T09:00:00.000Z"));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

async function seedPaidEvent() {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);

  const seeded = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const admin = await insertAdmin(ctx, org._id);
    const helper = await insertHelper(ctx, org._id);
    const event = await insertEvent(ctx, { orgId: org._id, ticketPriceCents: 2_500 });

    await insertDiscountCode(ctx, { event, code: "HALF", type: "percent", value: 50 });
    await insertDiscountCode(ctx, { event, code: "FREE", type: "percent", value: 100 });

    return { event, admin, helper };
  });

  return {
    t,
    ...seeded,
    asAdmin: t.withIdentity({ subject: seeded.admin.user.subject }),
    asHelper: t.withIdentity({ subject: seeded.helper.user.subject }),
  };
}

async function checkout(
  t: TestConvexApp,
  eventSlug: string,
  attendeeEmail: string,
  options: { discountCode?: string; stripeSessionId?: string } = {},
) {
  const prepared = await prepareVerified(t, {
    eventSlug,
    attendeeName: attendeeEmail,
    attendeeEmail,
    answers: {},
    discountCode: options.discountCode,
    submissionKey: nextSubmissionKey(),
  });

  if (prepared.kind !== "paid" || !options.stripeSessionId) return;

  await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId: prepared.checkoutId,
    stripeSessionId: options.stripeSessionId,
  });
  await t.mutation(internal.checkouts.lifecycle.complete, {
    stripeSessionId: options.stripeSessionId,
  });
}

test("revenue sums what completed Checkouts paid and the discounts they got", async () => {
  const { t, event, asAdmin } = await seedPaidEvent();

  await checkout(t, event.slug, "full@example.com", { stripeSessionId: "cs_full" });
  await checkout(t, event.slug, "half@example.com", {
    discountCode: "HALF",
    stripeSessionId: "cs_half",
  });
  await checkout(t, event.slug, "free@example.com", { discountCode: "FREE" });
  await checkout(t, event.slug, "pending@example.com");

  expect(await asAdmin.query(api.analytics.revenueForEvent, { eventId: event._id })).toEqual({
    paidCents: 3_750,
    discountCents: 3_750,
    capped: false,
  });
});

test("a Helper cannot read an Event's revenue", async () => {
  const { event, asHelper } = await seedPaidEvent();

  await expect(
    asHelper.query(api.analytics.revenueForEvent, { eventId: event._id }),
  ).rejects.toThrow("You do not have permission to perform this action");
});

test("the participants export carries the amount paid and the Discount Code used", async () => {
  const { t, event, asAdmin } = await seedPaidEvent();

  await checkout(t, event.slug, "half@example.com", {
    discountCode: "HALF",
    stripeSessionId: "cs_half",
  });
  await checkout(t, event.slug, "free@example.com", { discountCode: "FREE" });
  await t.run(async (ctx) => {
    await insertRegistration(ctx, { event, email: "added@example.com" });

    const half = await ctx.db
      .query("discountCodes")
      .withIndex("by_event_and_code", (q) => q.eq("eventId", event._id).eq("code", "HALF"))
      .unique();

    if (!half) throw new Error("Expected the HALF Discount Code");

    await ctx.db.patch("discountCodes", half._id, { code: "RENAMED" });
  });

  const { page } = await asAdmin.query(api.registrations.exportPage, {
    eventId: event._id,
    paginationOpts: { numItems: 10, cursor: null },
  });

  expect(
    page.map(({ attendeeEmail, amountPaidCents, discountCode }) => ({
      attendeeEmail,
      amountPaidCents,
      discountCode,
    })),
  ).toEqual([
    { attendeeEmail: "half@example.com", amountPaidCents: 1_250, discountCode: "HALF" },
    { attendeeEmail: "free@example.com", amountPaidCents: 0, discountCode: "FREE" },
    { attendeeEmail: "added@example.com", amountPaidCents: null, discountCode: null },
  ]);
});
