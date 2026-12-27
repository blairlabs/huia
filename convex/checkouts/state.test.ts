/// <reference types="vite/client" />
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { expect, test } from "vite-plus/test";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import schema from "@/convex/schema";
import {
  insertDiscountCode,
  insertEvent,
  insertExpiredCheckout,
  insertOrganization,
  insertRegistration,
} from "@/convex/test/huiaFixtures.testHelper";
import { TICKET_HANDOFF_WINDOW_MS } from "@/shared/limits";
import {
  assertCheckoutInvariants,
  checkoutInvariantError,
  deriveCheckoutState,
  transitionCheckout,
} from "@/convex/checkouts/state";
import type {
  CheckoutEvent,
  CheckoutEventType,
  CheckoutStateKind,
  CheckoutTransition,
} from "@/convex/checkouts/state";

const modules = import.meta.glob(["/convex/**/*.ts", "!/convex/**/*.test.ts"]);

const NOW = Date.parse("2026-10-28T09:00:00.000Z");

type CheckoutIds = {
  checkoutId: Id<"checkoutSessions">;
  eventId: Id<"events">;
  registrationId: Id<"registrations">;
  discountCodeId: Id<"discountCodes">;
};

async function checkoutIds(): Promise<CheckoutIds> {
  const t = convexTest(schema, modules);

  return await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);
    const event = await insertEvent(ctx, { orgId: organization._id, ticketPriceCents: 2_500 });
    const { registration } = await insertRegistration(ctx, { event });
    const code = await insertDiscountCode(ctx, { event, code: "SAVE" });
    const checkout = await insertExpiredCheckout(ctx, { event });

    return {
      checkoutId: checkout._id,
      eventId: event._id,
      registrationId: registration._id,
      discountCodeId: code._id,
    };
  });
}

function checkoutDoc(
  ids: CheckoutIds,
  overrides: Partial<Doc<"checkoutSessions">> = {},
): Doc<"checkoutSessions"> {
  return {
    _id: ids.checkoutId,
    _creationTime: NOW,
    eventId: ids.eventId,
    attendeeName: "Ana Ngata",
    attendeeEmail: "ana@example.com",
    fieldValues: {},
    amountCents: 2_500,
    searchText: "",
    status: "pending",
    detail: { kind: "pending", seatHeld: false, discountReserved: false },
    submissionKey: "submission_under_test",
    stripeExpiresAt: Math.floor((NOW + 60_000) / 1_000),
    expiresAt: NOW + 60_000,
    updatedAt: NOW,
    ...overrides,
  };
}

function completedDoc(
  ids: CheckoutIds,
  overrides: Partial<Doc<"checkoutSessions">> = {},
): Doc<"checkoutSessions"> {
  return checkoutDoc(ids, {
    status: "completed",
    detail: {
      kind: "completed",
      registrationId: ids.registrationId,
      completedAt: NOW,
      ticketHandoffOpen: true,
    },
    ...overrides,
  });
}

function events(ids: CheckoutIds): Record<CheckoutEventType, CheckoutEvent> {
  return {
    "stripe-session-attached": {
      type: "stripe-session-attached",
      now: NOW,
      stripeSessionId: "cs_test",
    },
    "async-payment-started": { type: "async-payment-started", now: NOW, holdMs: 60_000 },
    "checkout-completed": {
      type: "checkout-completed",
      now: NOW,
      registrationId: ids.registrationId,
    },
    "checkout-expired": { type: "checkout-expired", now: NOW },
    "checkout-superseded": { type: "checkout-superseded", now: NOW },
    "replacement-started": { type: "replacement-started", now: NOW, until: NOW + 90_000 },
    "checkout-refunded": { type: "checkout-refunded", now: NOW, stripeSessionId: "cs_test" },
    "ticket-handoff-closed": { type: "ticket-handoff-closed", now: NOW },
    "refund-succeeded": { type: "refund-succeeded", now: NOW },
    "refund-failed": { type: "refund-failed", now: NOW },
  };
}

function allowedTransition(transition: CheckoutTransition) {
  if (transition.outcome !== "applied") {
    throw new Error(transition.outcome === "rejected" ? transition.reason : "ignored");
  }

  return transition;
}

function everyDoc(ids: CheckoutIds): Doc<"checkoutSessions">[] {
  return [
    checkoutDoc(ids),
    checkoutDoc(ids, {
      detail: {
        kind: "pending",
        seatHeld: true,
        discountReserved: true,
        attachingUntil: NOW + 1_000,
      },
      discount: { codeId: ids.discountCodeId, code: "SAVE", amountCents: 1_250 },
    }),
    checkoutDoc(ids, { expiresAt: NOW - 1_000 }),
    completedDoc(ids),
    completedDoc(ids, {
      detail: {
        kind: "completed",
        registrationId: ids.registrationId,
        completedAt: NOW,
        ticketHandoffOpen: false,
      },
    }),
    checkoutDoc(ids, { status: "expired", detail: { kind: "expired" } }),
    checkoutDoc(ids, {
      status: "refunded",
      detail: { kind: "refunded", refund: { kind: "pending" } },
    }),
    checkoutDoc(ids, {
      status: "refunded",
      detail: { kind: "refunded", refund: { kind: "failed", at: NOW } },
    }),
    checkoutDoc(ids, {
      status: "refunded",
      detail: { kind: "refunded", refund: { kind: "succeeded", at: NOW } },
    }),
  ];
}

test("derives every stored Checkout field into one state", async () => {
  const ids = await checkoutIds();

  expect(deriveCheckoutState(checkoutDoc(ids), NOW)).toMatchObject({
    kind: "pending",
    seatHeld: false,
    discountCodeId: null,
    discountReserved: false,
    stripeSession: { kind: "unattached" },
    lapsed: false,
  });

  expect(
    deriveCheckoutState(
      checkoutDoc(ids, {
        detail: {
          kind: "pending",
          seatHeld: true,
          discountReserved: true,
          attachingUntil: NOW + 1_000,
        },
        discount: { codeId: ids.discountCodeId, code: "SAVE", amountCents: 1_250 },
      }),
      NOW,
    ),
  ).toMatchObject({
    kind: "pending",
    seatHeld: true,
    discountCodeId: ids.discountCodeId,
    discountReserved: true,
    stripeSession: { kind: "attaching", until: NOW + 1_000 },
  });

  expect(
    deriveCheckoutState(
      checkoutDoc(ids, {
        stripeSessionId: "cs_attached",
        detail: {
          kind: "pending",
          seatHeld: false,
          discountReserved: false,
          attachingUntil: NOW + 1,
        },
      }),
      NOW,
    ),
  ).toMatchObject({ stripeSession: { kind: "attached", id: "cs_attached" } });

  expect(deriveCheckoutState(checkoutDoc(ids, { expiresAt: NOW }), NOW)).toMatchObject({
    lapsed: true,
  });
  expect(deriveCheckoutState(completedDoc(ids), NOW)).toMatchObject({
    kind: "completed",
    registrationId: ids.registrationId,
    ticketHandoff: "open",
  });
  expect(
    deriveCheckoutState(
      completedDoc(ids, {
        detail: {
          kind: "completed",
          registrationId: ids.registrationId,
          completedAt: NOW,
          ticketHandoffOpen: false,
        },
      }),
      NOW,
    ),
  ).toMatchObject({ ticketHandoff: "closed" });
  expect(
    deriveCheckoutState(checkoutDoc(ids, { status: "expired", detail: { kind: "expired" } }), NOW),
  ).toMatchObject({
    kind: "expired",
  });
  expect(
    deriveCheckoutState(
      checkoutDoc(ids, {
        status: "refunded",
        detail: { kind: "refunded", refund: { kind: "pending" } },
      }),
      NOW,
    ),
  ).toMatchObject({
    kind: "refunded",
    refundSettled: false,
    refundFailed: false,
  });
  expect(
    deriveCheckoutState(
      checkoutDoc(ids, {
        status: "refunded",
        detail: { kind: "refunded", refund: { kind: "succeeded", at: NOW } },
      }),
      NOW,
    ),
  ).toMatchObject({ refundSettled: true, refundFailed: false });
  expect(
    deriveCheckoutState(
      checkoutDoc(ids, {
        status: "refunded",
        detail: { kind: "refunded", refund: { kind: "failed", at: NOW } },
      }),
      NOW,
    ),
  ).toMatchObject({ refundSettled: false, refundFailed: true });
});

const EXPECTED_OUTCOMES: Record<
  CheckoutStateKind,
  Record<CheckoutEventType, CheckoutTransition["outcome"]>
> = {
  pending: {
    "stripe-session-attached": "applied",
    "async-payment-started": "applied",
    "checkout-completed": "applied",
    "replacement-started": "rejected",
    "checkout-superseded": "applied",
    "checkout-expired": "applied",
    "checkout-refunded": "applied",
    "ticket-handoff-closed": "rejected",
    "refund-succeeded": "ignored",
    "refund-failed": "ignored",
  },
  completed: {
    "stripe-session-attached": "applied",
    "async-payment-started": "ignored",
    "checkout-completed": "rejected",
    "replacement-started": "ignored",
    "checkout-superseded": "ignored",
    "checkout-expired": "ignored",
    "checkout-refunded": "rejected",
    "ticket-handoff-closed": "applied",
    "refund-succeeded": "ignored",
    "refund-failed": "ignored",
  },
  expired: {
    "stripe-session-attached": "applied",
    "async-payment-started": "ignored",
    "checkout-completed": "applied",
    "replacement-started": "ignored",
    "checkout-superseded": "ignored",
    "checkout-expired": "ignored",
    "checkout-refunded": "applied",
    "ticket-handoff-closed": "rejected",
    "refund-succeeded": "ignored",
    "refund-failed": "ignored",
  },
  refunded: {
    "stripe-session-attached": "applied",
    "async-payment-started": "ignored",
    "checkout-completed": "rejected",
    "replacement-started": "ignored",
    "checkout-superseded": "ignored",
    "checkout-expired": "ignored",
    "checkout-refunded": "rejected",
    "ticket-handoff-closed": "rejected",
    "refund-succeeded": "applied",
    "refund-failed": "applied",
  },
};

test("every state applies, ignores or rejects every event", async () => {
  const ids = await checkoutIds();

  const states = [
    checkoutDoc(ids),
    completedDoc(ids),
    checkoutDoc(ids, { status: "expired", detail: { kind: "expired" } }),
    checkoutDoc(ids, {
      status: "refunded",
      detail: { kind: "refunded", refund: { kind: "pending" } },
    }),
  ].map((doc) => deriveCheckoutState(doc, NOW));

  for (const state of states) {
    for (const event of Object.values(events(ids))) {
      expect(transitionCheckout(state, event).outcome, `${state.kind} × ${event.type}`).toBe(
        EXPECTED_OUTCOMES[state.kind][event.type],
      );
    }
  }
});

test("superseding a Checkout expires its Stripe session as well", async () => {
  const ids = await checkoutIds();

  const superseded = allowedTransition(
    transitionCheckout(
      deriveCheckoutState(checkoutDoc(ids, { stripeSessionId: "cs_superseded" }), NOW),
      events(ids)["checkout-superseded"],
    ),
  );

  expect(superseded.fields).toMatchObject({ status: "expired" });
  expect(superseded.effects).toEqual([
    { type: "expireStripeSession", stripeSessionId: "cs_superseded" },
  ]);
  expect(
    allowedTransition(
      transitionCheckout(
        deriveCheckoutState(checkoutDoc(ids), NOW),
        events(ids)["checkout-superseded"],
      ),
    ).effects,
  ).toEqual([]);
});

test("a rejection names the state and the event", async () => {
  const ids = await checkoutIds();

  expect(
    transitionCheckout(
      deriveCheckoutState(completedDoc(ids), NOW),
      events(ids)["checkout-refunded"],
    ),
  ).toMatchObject({
    outcome: "rejected",
    reason: "A completed checkout cannot handle checkout-refunded",
  });
});

test("every applied transition leaves a Checkout that satisfies the invariants", async () => {
  const ids = await checkoutIds();

  for (const doc of everyDoc(ids)) {
    for (const event of Object.values(events(ids))) {
      const transition = transitionCheckout(deriveCheckoutState(doc, NOW), event);

      if (transition.outcome !== "applied") continue;

      expect(
        checkoutInvariantError({ ...doc, ...transition.fields }),
        `${doc.status} × ${event.type}`,
      ).toBeNull();
    }
  }
});

test("a payment on an expired Checkout for a full event schedules the refund", async () => {
  const ids = await checkoutIds();

  const refunded = allowedTransition(
    transitionCheckout(
      deriveCheckoutState(
        checkoutDoc(ids, { status: "expired", detail: { kind: "expired" } }),
        NOW,
      ),
      events(ids)["checkout-refunded"],
    ),
  );

  expect(refunded.fields).toMatchObject({ status: "refunded" });
  expect(refunded.effects).toEqual([
    { type: "scheduleOverflowRefund", checkoutId: ids.checkoutId, stripeSessionId: "cs_test" },
  ]);
});

test("attaching a Stripe session records it and expires a superseded Session", async () => {
  const ids = await checkoutIds();
  const checkoutEvents = events(ids);

  const pending = allowedTransition(
    transitionCheckout(
      deriveCheckoutState(checkoutDoc(ids), NOW),
      checkoutEvents["stripe-session-attached"],
    ),
  );

  expect(pending.fields).toEqual({
    stripeSessionId: "cs_test",
    detail: {
      kind: "pending",
      seatHeld: false,
      discountReserved: false,
      attachingUntil: undefined,
    },
    updatedAt: NOW,
  });
  expect(pending.state).toMatchObject({ kind: "pending", stripeSession: { kind: "attached" } });
  expect(pending.effects).toEqual([]);

  const expired = allowedTransition(
    transitionCheckout(
      deriveCheckoutState(
        checkoutDoc(ids, { status: "expired", detail: { kind: "expired" } }),
        NOW,
      ),
      checkoutEvents["stripe-session-attached"],
    ),
  );

  expect(expired.state).toMatchObject({ kind: "expired" });
  expect(expired.effects).toEqual([{ type: "expireStripeSession", stripeSessionId: "cs_test" }]);

  const completed = allowedTransition(
    transitionCheckout(
      deriveCheckoutState(completedDoc(ids), NOW),
      checkoutEvents["stripe-session-attached"],
    ),
  );

  expect(completed.state).toMatchObject({ kind: "completed", ticketHandoff: "open" });
  expect(completed.effects).toEqual([]);
});

test("an async payment extends the hold and schedules its release", async () => {
  const ids = await checkoutIds();
  const checkoutEvents = events(ids);

  const held = allowedTransition(
    transitionCheckout(
      deriveCheckoutState(
        checkoutDoc(ids, {
          detail: { kind: "pending", seatHeld: true, discountReserved: false },
        }),
        NOW,
      ),
      checkoutEvents["async-payment-started"],
    ),
  );

  expect(held.fields).toEqual({ expiresAt: NOW + 60_000, updatedAt: NOW });
  expect(held.state).toMatchObject({ kind: "pending", lapsed: false });
  expect(held.effects).toEqual([
    { type: "scheduleHoldRelease", checkoutId: ids.checkoutId, at: NOW + 60_000 },
  ]);

  const unheld = allowedTransition(
    transitionCheckout(
      deriveCheckoutState(checkoutDoc(ids), NOW),
      checkoutEvents["async-payment-started"],
    ),
  );

  expect(unheld.effects).toEqual([]);

  const alreadyLater = allowedTransition(
    transitionCheckout(
      deriveCheckoutState(checkoutDoc(ids, { expiresAt: NOW + 600_000 }), NOW),
      checkoutEvents["async-payment-started"],
    ),
  );

  expect(alreadyLater.fields).toMatchObject({ expiresAt: NOW + 600_000 });
});

test("completing moves the Seat hold into the Registration and opens the Ticket handoff", async () => {
  const ids = await checkoutIds();
  const checkoutEvents = events(ids);

  const reserved = allowedTransition(
    transitionCheckout(
      deriveCheckoutState(
        checkoutDoc(ids, {
          discount: { codeId: ids.discountCodeId, code: "SAVE", amountCents: 1_250 },
          detail: { kind: "pending", seatHeld: true, discountReserved: true },
        }),
        NOW,
      ),
      checkoutEvents["checkout-completed"],
    ),
  );

  expect(reserved.state).toMatchObject({
    kind: "completed",
    registrationId: ids.registrationId,
    ticketHandoff: "open",
  });
  expect(reserved.fields).toEqual({
    status: "completed",
    detail: {
      kind: "completed",
      registrationId: ids.registrationId,
      completedAt: NOW,
      ticketHandoffOpen: true,
    },
    updatedAt: NOW,
  });
  expect(reserved.effects).toEqual([
    { type: "countRevenue" },
    {
      type: "scheduleTicketHandoffClose",
      checkoutId: ids.checkoutId,
      delayMs: TICKET_HANDOFF_WINDOW_MS,
    },
  ]);

  const unreserved = allowedTransition(
    transitionCheckout(
      deriveCheckoutState(
        checkoutDoc(ids, {
          discount: { codeId: ids.discountCodeId, code: "SAVE", amountCents: 1_250 },
        }),
        NOW,
      ),
      checkoutEvents["checkout-completed"],
    ),
  );

  expect(unreserved.effects).toEqual([
    { type: "consumeDiscountUse", discountCodeId: ids.discountCodeId },
    { type: "countRevenue" },
    {
      type: "scheduleTicketHandoffClose",
      checkoutId: ids.checkoutId,
      delayMs: TICKET_HANDOFF_WINDOW_MS,
    },
  ]);
});

test("a payment that lands after expiry completes and consumes the released discount", async () => {
  const ids = await checkoutIds();

  const completed = allowedTransition(
    transitionCheckout(
      deriveCheckoutState(
        checkoutDoc(ids, {
          status: "expired",
          detail: { kind: "expired" },
          discount: { codeId: ids.discountCodeId, code: "SAVE", amountCents: 1_250 },
        }),
        NOW,
      ),
      events(ids)["checkout-completed"],
    ),
  );

  expect(completed.fields).toMatchObject({ status: "completed", detail: { kind: "completed" } });
  expect(completed.effects).toEqual([
    { type: "consumeDiscountUse", discountCodeId: ids.discountCodeId },
    { type: "countRevenue" },
    {
      type: "scheduleTicketHandoffClose",
      checkoutId: ids.checkoutId,
      delayMs: TICKET_HANDOFF_WINDOW_MS,
    },
  ]);
});

test("expiring releases the Seat hold and the reserved Discount Code use", async () => {
  const ids = await checkoutIds();
  const checkoutEvents = events(ids);

  const expired = allowedTransition(
    transitionCheckout(
      deriveCheckoutState(
        checkoutDoc(ids, {
          discount: { codeId: ids.discountCodeId, code: "SAVE", amountCents: 1_250 },
          detail: { kind: "pending", seatHeld: true, discountReserved: true },
        }),
        NOW,
      ),
      checkoutEvents["checkout-expired"],
    ),
  );

  expect(expired.fields).toEqual({
    status: "expired",
    detail: { kind: "expired" },
    updatedAt: NOW,
  });
  expect(expired.state).toMatchObject({ kind: "expired", discountCodeId: ids.discountCodeId });
  expect(expired.effects).toEqual([
    { type: "releaseDiscountUse", discountCodeId: ids.discountCodeId },
    { type: "releaseSeat", eventId: ids.eventId },
  ]);

  const idle = allowedTransition(
    transitionCheckout(
      deriveCheckoutState(checkoutDoc(ids), NOW),
      checkoutEvents["checkout-expired"],
    ),
  );

  expect(idle.effects).toEqual([]);
});

test("refunding an overflow payment releases both holds and schedules the refund", async () => {
  const ids = await checkoutIds();

  const refunded = allowedTransition(
    transitionCheckout(
      deriveCheckoutState(
        checkoutDoc(ids, {
          discount: { codeId: ids.discountCodeId, code: "SAVE", amountCents: 1_250 },
          detail: { kind: "pending", seatHeld: true, discountReserved: true },
        }),
        NOW,
      ),
      events(ids)["checkout-refunded"],
    ),
  );

  expect(refunded.fields).toEqual({
    status: "refunded",
    detail: { kind: "refunded", refund: { kind: "pending" } },
    updatedAt: NOW,
  });
  expect(refunded.state).toMatchObject({
    kind: "refunded",
    refundSettled: false,
    refundFailed: false,
  });
  expect(refunded.effects).toEqual([
    { type: "releaseDiscountUse", discountCodeId: ids.discountCodeId },
    { type: "releaseSeat", eventId: ids.eventId },
    {
      type: "scheduleOverflowRefund",
      checkoutId: ids.checkoutId,
      stripeSessionId: "cs_test",
    },
  ]);
});

test("closing the Ticket handoff closes only that flag", async () => {
  const ids = await checkoutIds();

  const closed = allowedTransition(
    transitionCheckout(
      deriveCheckoutState(completedDoc(ids), NOW),
      events(ids)["ticket-handoff-closed"],
    ),
  );

  expect(closed.fields).toEqual({
    detail: {
      kind: "completed",
      registrationId: ids.registrationId,
      completedAt: NOW,
      ticketHandoffOpen: false,
    },
  });
  expect(closed.state).toMatchObject({ kind: "completed", ticketHandoff: "closed" });
  expect(closed.effects).toEqual([]);
});

test("the latest refund outcome wins and notifies again", async () => {
  const ids = await checkoutIds();
  const checkoutEvents = events(ids);

  const succeededDoc = checkoutDoc(ids, {
    status: "refunded",
    detail: { kind: "refunded", refund: { kind: "succeeded", at: NOW } },
  });

  const failed = allowedTransition(
    transitionCheckout(deriveCheckoutState(succeededDoc, NOW), checkoutEvents["refund-failed"]),
  );

  expect(failed.fields).toEqual({
    detail: { kind: "refunded", refund: { kind: "failed", at: NOW } },
    updatedAt: NOW,
  });
  expect(failed.effects).toEqual([{ type: "notifyRefund", outcome: "refund_failed" }]);

  const recovered = allowedTransition(
    transitionCheckout(failed.state, checkoutEvents["refund-succeeded"]),
  );

  expect(recovered.fields).toEqual({
    detail: { kind: "refunded", refund: { kind: "succeeded", at: NOW } },
    updatedAt: NOW,
  });
  expect(recovered.effects).toEqual([{ type: "notifyRefund", outcome: "refunded" }]);
});

test("recording a refund outcome notifies once and then stays idempotent", async () => {
  const ids = await checkoutIds();
  const checkoutEvents = events(ids);

  const pending = deriveCheckoutState(
    checkoutDoc(ids, {
      status: "refunded",
      detail: { kind: "refunded", refund: { kind: "pending" } },
    }),
    NOW,
  );

  const succeeded = allowedTransition(
    transitionCheckout(pending, checkoutEvents["refund-succeeded"]),
  );

  expect(succeeded.fields).toEqual({
    detail: { kind: "refunded", refund: { kind: "succeeded", at: NOW } },
    updatedAt: NOW,
  });
  expect(succeeded.effects).toEqual([{ type: "notifyRefund", outcome: "refunded" }]);

  expect(
    transitionCheckout(
      deriveCheckoutState(
        checkoutDoc(ids, {
          status: "refunded",
          detail: { kind: "refunded", refund: { kind: "succeeded", at: NOW } },
        }),
        NOW,
      ),
      checkoutEvents["refund-succeeded"],
    ).outcome,
  ).toBe("ignored");
  expect(
    transitionCheckout(
      deriveCheckoutState(
        checkoutDoc(ids, {
          status: "refunded",
          detail: { kind: "refunded", refund: { kind: "failed", at: NOW } },
        }),
        NOW,
      ),
      checkoutEvents["refund-failed"],
    ).outcome,
  ).toBe("ignored");

  const failure = allowedTransition(transitionCheckout(pending, checkoutEvents["refund-failed"]));

  expect(failure.fields).toEqual({
    detail: { kind: "refunded", refund: { kind: "failed", at: NOW } },
    updatedAt: NOW,
  });
  expect(failure.effects).toEqual([{ type: "notifyRefund", outcome: "refund_failed" }]);
});

test("invariants are checked in one place", async () => {
  const ids = await checkoutIds();

  for (const doc of everyDoc(ids)) {
    expect(checkoutInvariantError(doc)).toBeNull();
  }

  expect(checkoutInvariantError(completedDoc(ids, { status: "pending" }))).toBe(
    "the checkout detail does not match its status",
  );
  expect(
    checkoutInvariantError(
      checkoutDoc(ids, {
        detail: { kind: "pending", seatHeld: false, discountReserved: true },
      }),
    ),
  ).toBe("a reserved discount code use has no discount code");
});

test("applying a transition to an invalid Checkout fails loudly", async () => {
  const ids = await checkoutIds();

  expect(() => assertCheckoutInvariants(completedDoc(ids, { status: "pending" }))).toThrow(
    "Invalid checkout: the checkout detail does not match its status",
  );
  expect(() => assertCheckoutInvariants(completedDoc(ids))).not.toThrow();
});

test("a Checkout being replaced keeps its holds when its session expires, until the replacement is due", async () => {
  const ids = await checkoutIds();

  const attached = checkoutDoc(ids, {
    stripeSessionId: "cs_replaced",
    detail: { kind: "pending", seatHeld: true, discountReserved: false },
  });

  const started = allowedTransition(
    transitionCheckout(deriveCheckoutState(attached, NOW), events(ids)["replacement-started"]),
  );

  expect(started.effects).toEqual([
    { type: "scheduleHoldRelease", checkoutId: ids.checkoutId, at: NOW + 90_000 },
  ]);

  const replacing = { ...attached, ...started.fields, expiresAt: NOW + 600_000 };

  const closed = allowedTransition(
    transitionCheckout(deriveCheckoutState(replacing, NOW), events(ids)["checkout-expired"]),
  );

  expect(closed.fields).toEqual({ expiresAt: NOW + 90_000, updatedAt: NOW });
  expect(closed.effects).toEqual([
    { type: "scheduleHoldRelease", checkoutId: ids.checkoutId, at: NOW + 90_000 },
  ]);

  const later = NOW + 90_000;

  const lapsed = allowedTransition(
    transitionCheckout(deriveCheckoutState({ ...replacing, ...closed.fields }, later), {
      type: "checkout-expired",
      now: later,
    }),
  );

  expect(lapsed.effects).toEqual([{ type: "releaseSeat", eventId: ids.eventId }]);
});
