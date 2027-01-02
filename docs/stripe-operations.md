# Stripe setup and payment recovery

Huia uses one Stripe account for paid Events. Stripe hosts Checkout; Convex receives payment, refund and dispute webhooks.

## Configure the Stripe account

1. Create a restricted API key for the intended Stripe account and environment. Grant Checkout Sessions read and write, PaymentIntents read, Charges read, Disputes read, and Refunds read and write. Refund status checks require read access as well as refund creation.
2. Set `STRIPE_SECRET_KEY` in `.env` and deploy, as [Deploy Huia for your organisation](self-hosting.md#settings) describes, or set it in the Convex dashboard under **Settings › Environment variables**. Use one of the two, never both: a deploy writes its own value over the dashboard's. The key never reaches the Worker.
3. Check that `APP_URL` is the public HTTPS origin where Huia runs. The deploy sets it. Checkout return links and email links use this value.
4. Configure `RESEND_API_KEY` and `EMAIL_FROM` for the verified sender, as [Deploy Huia for your organisation](self-hosting.md#email) describes. The local mailbox transport is available only on a local Convex deployment.
5. Add a snapshot webhook destination at `https://<deployment>.convex.site/webhooks/stripe`. Use the Convex **site** URL, not its cloud API URL or the frontend URL.
6. Set the destination's API version to `2026-12-16.endive`, matching `convex/lib/stripeApiVersion.ts`.
7. Subscribe the destination to these events:

   - `checkout.session.completed`
   - `checkout.session.async_payment_succeeded`
   - `checkout.session.async_payment_failed`
   - `checkout.session.expired`
   - `charge.dispute.created`
   - `charge.dispute.updated`
   - `charge.dispute.closed`
   - `refund.created`
   - `refund.updated`
   - `refund.failed`

8. Set `STRIPE_WEBHOOK_SECRET` to that destination's signing secret, in the same place as the key.
9. In Huia, configure a Notification destination and enable **Payment dispute updated**, **Payment refunded**, and **Refund failed**. Notifications reach configured destinations, not every Admin automatically.

Keep the deployment’s canonical URL stable while Checkouts are outstanding. Reconcile those payments before changing it, because the URL identifies the deployment in Session metadata.

Test and live Stripe environments have separate keys, destinations, and signing secrets. Never use the emulator key for a cloud deployment. `STRIPE_API_BASE_URL` affects only local deployments.

Stripe documents [restricted keys](https://docs.stripe.com/keys), [snapshot webhook destinations](https://docs.stripe.com/webhooks), and [dispute states](https://docs.stripe.com/api/disputes/object).

## Payment receipts

Huia passes the buyer email as Stripe's receipt email when creating Checkout. Stripe emails its standard payment receipt for successful live payments. Test-mode payments do not trigger that automatic email, so use the Huia receipt links below when verifying a sandbox. Huia's confirmation email does not duplicate the receipt link.

Huia does not store receipt URLs because Stripe-hosted receipt links expire. The Ticket page and Payments table retrieve a fresh link from the payment's latest Charge when someone chooses **View payment receipt** or **Open receipt**. A free or fully discounted Registration has no Stripe payment and therefore no receipt link.

These are Stripe payment receipts, not itemised GST invoices. The Organisation remains responsible for its GST invoice and taxable-supply obligations.

## Verify a release

1. Run `pnpm check:changed` and `pnpm check:worker` before release.
2. Deploy the release to the intended stage with `pnpm alchemy deploy --stage <stage>`. A deploy pushes the Convex backend and the Worker; it does not configure Stripe webhooks.
3. Verify that the Stripe destination has all ten subscriptions and the matching API version and signing secret. An existing destination needs the dispute and refund subscriptions added explicitly.
4. In a Stripe sandbox, complete a paid Registration. Confirm that Huia issues one Ticket and confirmation email, exposes the receipt from the Ticket page and Payments table, and acknowledges a repeated webhook without creating another Registration.
5. Test a delayed payment method. A completed Session can remain unpaid while the payment processes; Huia must keep that payment pending.
6. Open a formal test dispute. Confirm that the Ticket becomes Suspended, its QR code disappears, manual check-in is blocked, and the configured Notification arrives.
7. Resolve the test dispute in the Organisation's favour. Confirm that entry stays suspended until an Admin restores or permanently voids the Ticket. A buyer win permanently voids it.

The success page checks Stripe once when it opens with the payment still unconfirmed, and updates by itself when a webhook records the payment. After 60 seconds without a result, it offers **Check payment status**. A timeout or failed Stripe lookup is not proof that payment failed.

When someone presses Cancel on Stripe's payment page, Huia expires the Session and, once Stripe confirms it, frees the place and emails the Waitlist. Cancelling after paying opens the success page instead. If Stripe cannot be reached, the place stays held until the Checkout runs out.

Submitting the form again, with corrected details or from a new tab, replaces an open Checkout for the same email. Huia first confirms with Stripe that the old Session is closed, and opens nothing new if it was paid or its payment is still settling. If Stripe cannot confirm, the person is asked to try again.

## Investigate a paid buyer without a Ticket

1. Find the payment and Checkout Session in the correct Stripe environment.
2. Read `client_reference_id` or `metadata.checkoutId` on the Session to identify the Huia Checkout.
3. Inspect the webhook delivery and Convex logs. HTTP 200 acknowledges a processed event, successful duplicate, a Session belonging to another application or deployment, or a correctly signed body that is not JSON (logged as `InvalidPayload`; redelivery cannot help). New Sessions carry a deployment marker; older Sessions are matched against local Checkout records. HTTP 400 rejects an invalid signature. HTTP 500 reports a missing `STRIPE_SECRET_KEY` or `STRIPE_WEBHOOK_SECRET`, or a Stripe lookup that Stripe rejected. HTTP 503 means Stripe was temporarily unavailable, or a payment for this deployment could not be applied yet. Stripe redelivers every non-2xx response.
4. Restore missing configuration or fix the reported processing error, then resend the event from Stripe. Completion is idempotent.
5. If the Event was deleted, inspect the retained Checkout payment record and refund. Open Sessions are expired during deletion; payments that still succeed enter the refund path instead of creating a Registration.

Deleting an Event retains Checkout payment records for late-payment and refund recovery. It does not automatically refund Registrations whose payments completed before deletion. Deleting an individual Registration does not issue a refund either.

## Recover a failed refund

1. Open the payment in Stripe and inspect its refund history before taking another action.
2. If a refund is still pending, wait for its outcome. Do not create a second refund.
3. If no successful or pending full refund exists, resolve the reported Stripe error and issue the remaining refund through Stripe. Confirm that the full payment has been returned.
4. After verifying the Stripe outcome and the target Convex deployment, use `checkouts/lifecycle:markRefunded` with the Checkout ID to record a successful refund. Do not mark a refund successful before Stripe confirms it.
5. Confirm that the buyer receives the refund outcome email and the configured Notification destination receives the update.

Huia retries temporary refund failures and checks pending refunds. After those attempts fail, the success page and buyer email request help instead of promising that a refund is on its way. The retained Checkout and its PaymentIntent identify the payment even after Event deletion.

## Resolve disputes

Use Stripe to submit evidence, accept a dispute, and inspect appeal deadlines. Huia records formal dispute and appeal states and controls Ticket validity.

A Ticket stays suspended while any dispute on its payment remains unresolved. After all disputes are won, an Admin can restore or permanently void it. If Huia first learns of a dispute after it was won, the Ticket is still suspended until an Admin makes that decision. Voiding before the Event starts releases the place through the existing Waitlist flow, preserves the Registration and check-in history, and does not itself issue a refund.

Event revenue is the money kept: when a dispute is lost, its amount comes off the dashboard, the participants export and MCP. Open and won disputes don't change it. While a lost dispute is being appealed, its amount is added back. Full and partial refunds made in the Stripe Dashboard come off as soon as Stripe creates them, and are added back if they fail or are cancelled. A payment never counts for less than zero, however much was refunded and disputed. Stripe's fees don't come off revenue; check those in Stripe.

Preliminary inquiries, early fraud warnings, and prevented disputes do not change Ticket validity. Refunds initiated independently in the Stripe Dashboard do not automatically revoke Tickets or free places; handle the Registration explicitly. Bans across future Events are outside this workflow.
