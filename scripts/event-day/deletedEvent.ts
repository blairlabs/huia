import { Effect } from "effect";
import { api } from "../../convex/_generated/api.js";
import { planGuest } from "./cast.ts";
import type { EventPlan } from "./cast.ts";
import { attempt, openTab, subscribe } from "./client.ts";
import { openHelper } from "./doors.ts";
import type { RuleInfo } from "./rules.ts";
import {
  fillInPaidForm,
  payOnOldPage,
  paymentIn,
  pressOnStripe,
  sendPaymentWebhook,
} from "./visitor.ts";
import { reportProblem, waitFor } from "./world.ts";
import type { World } from "./world.ts";

const REFUNDED: RuleInfo = {
  name: "Someone paying for an event that is then deleted gets their money back and is told",
  severity: "critical",
  experience:
    "Someone pays for an event that no longer exists and hears nothing about their money.",
};

const PLAN: EventPlan = {
  key: "tasting",
  name: "Pottery workshop",
  slug: "pottery-workshop",
  capacity: 5,
  priceCents: 3_000,
  discountCodes: [],
  sessions: [],
};

/** Someone at the payment page of an event, on the "payment successful" page or about to be. */
type Buyer = { readonly name: string; readonly sessionId: string; readonly email: string };

/** The organiser deletes an event while one person has its payment page open and another has paid, but Stripe's message about it is still on its way. */
export const deleteEventDuringPayment = Effect.fn("deleteEventDuringPayment")(function* (
  world: World,
) {
  const { client: organizer } = yield* openHelper(world, "the organiser", world.dashboard);

  const eventId = yield* attempt(world.ledger, "Create an event", async () => {
    const id = await organizer.mutation(api.events.edit.create, { name: PLAN.name });

    await organizer.mutation(api.events.edit.update, {
      eventId: id,
      slug: PLAN.slug,
      capacity: PLAN.capacity ?? 0,
      ticketPriceCents: PLAN.priceCents,
    });
    await organizer.mutation(api.events.lifecycle.setStatus, {
      eventId: id,
      from: "draft",
      status: "open",
    });

    return id;
  });

  world.ledger.passingEvents.push(PLAN.name);

  /** The same day as everyone else sees, except that this event stands in for the tasting. */
  const here: World = {
    ...world,
    events: { ...world.events, tasting: PLAN },
    eventIds: new Map([...world.eventIds, ["tasting", eventId]]),
  };

  const reachPayment = Effect.fnUntraced(function* (name: string) {
    const person = planGuest(world.seed, "tasting", name);
    const form = yield* fillInPaidForm(here, person);
    const answer = yield* form?.checkOut() ?? Effect.undefined;

    if (answer?.kind !== "redirect") {
      yield* reportProblem(world, `${person.id} never reached the payment page for ${PLAN.name}`);

      return [];
    }

    return [{ name, sessionId: paymentIn(answer.url), email: person.email }] satisfies Buyer[];
  });

  const [[atPayment], [paid]] = yield* Effect.all([reachPayment("Ropata"), reachPayment("Sina")], {
    concurrency: "unbounded",
  });

  if (!atPayment || !paid) return;

  const recordPayment = ({ email, sessionId }: Buyer) => {
    world.ledger.payments.push({ event: "tasting", email, sessionId, cents: PLAN.priceCents });
  };

  yield* pressOnStripe(world, paid.sessionId, "pay-delayed");
  recordPayment(paid);
  yield* attempt(world.ledger, "Delete an event", () =>
    organizer.mutation(api.events.lifecycle.remove, { eventId }),
  );
  yield* Effect.sleep("2 seconds");
  yield* sendPaymentWebhook(world, paid.sessionId, 1);

  const owed = [paid];

  /** The page may already be closed, which is just as good. */
  if (yield* payOnOldPage(world, atPayment.sessionId)) {
    recordPayment(atPayment);
    owed.push(atPayment);
  }

  yield* Effect.forEach(
    owed,
    Effect.fnUntraced(function* ({ name, email, sessionId }) {
      const client = yield* openTab(world);

      const latest = yield* subscribe(world, client, api.checkouts.lifecycle.statusBySession, {
        stripeSessionId: sessionId,
      });

      const isTold = yield* waitFor(`The refund email to ${name}`, () =>
        world.inbox.some((mail) => mail.to === email && mail.subject.includes("refunded"))
          ? true
          : undefined,
      ).pipe(Effect.orElseSucceed(() => false));

      const isShown = yield* waitFor(`The payment page showing ${name} the refund`, () =>
        latest()?.status === "refunded" ? true : undefined,
      ).pipe(Effect.orElseSucceed(() => false));

      if (!isTold || !isShown) {
        world.violations.push({
          rule: REFUNDED,
          found: `${email} paid as the event was deleted, ${isTold ? "got a refund email" : "got no refund email in 30 seconds"}, and the payment page shows: ${isShown ? "refunded" : (latest()?.status ?? "nothing")}`,
        });
      }
    }),
    { concurrency: "unbounded", discard: true },
  );
  world.ledger.reached.add("the organiser deleted an event while people were paying");
}, Effect.scoped);
