import { Effect } from "effect";
import { api } from "../../convex/_generated/api.js";
import { planGuest } from "./cast.ts";
import { attempt, openTab, subscribe } from "./client.ts";
import { openHelper } from "./doors.ts";
import { openPassingEvent } from "./passingEvent.ts";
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

const PLAN = { name: "Pottery workshop", slug: "pottery-workshop" };

const PRICE_CENTS = 3_000;

/** Someone at the payment page of an event, on the "payment successful" page or about to be. */
type Buyer = { readonly name: string; readonly sessionId: string; readonly email: string };

/** The organiser deletes an event while one person has its payment page open and another has paid, but Stripe's message about it is still on its way. */
export const deleteEventDuringPayment = Effect.fn("deleteEventDuringPayment")(function* (
  world: World,
) {
  const { client: organizer } = yield* openHelper(world, "the organiser", world.dashboard);

  const { eventId, here } = yield* openPassingEvent(world, organizer, PLAN, {
    capacity: 5,
    ticketPriceCents: PRICE_CENTS,
  });

  const reachPayment = Effect.fnUntraced(function* (name: string) {
    const person = planGuest(world.seed, "tasting", name);
    const form = yield* fillInPaidForm(here, person);
    const answer = yield* form.checkOut();

    if (answer.kind !== "redirect") {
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
    world.ledger.payments.push({ event: "tasting", email, sessionId, cents: PRICE_CENTS });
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
