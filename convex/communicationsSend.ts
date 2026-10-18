"use node";

import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { env, internalAction, type ActionCtx } from "./_generated/server";
import { renderBroadcastEmail } from "./emails/broadcast";
import { isResendConfigured } from "./lib/resend";
import { buildVariableMap, interpolate } from "./lib/templateVariables";

type BatchSendData = NonNullable<Awaited<ReturnType<typeof loadBatch>>>;
type Recipient = BatchSendData["recipients"][number];

async function loadBatch(
  ctx: ActionCtx,
  campaignId: Id<"emailCampaigns">,
  deliveryIds: Id<"emailDeliveries">[],
) {
  return await ctx.runQuery(internal.communicationsDispatch.batchSendData, {
    campaignId,
    deliveryIds,
  });
}

// RFC 8058 one-click unsubscribe. Mail clients POST to this URL; the in-body
// link goes to the app's confirm page instead.
function unsubscribeHeaders(token: string) {
  const oneClickUrl = new URL("/unsubscribe/one-click", env.CONVEX_SITE_URL);
  oneClickUrl.searchParams.set("token", token);
  return [
    { name: "List-Unsubscribe", value: `<${oneClickUrl.toString()}>` },
    { name: "List-Unsubscribe-Post", value: "List-Unsubscribe=One-Click" },
  ];
}

async function renderRecipient(data: BatchSendData, recipient: Recipient, appUrl: string) {
  const vars = buildVariableMap(recipient.registration, data.fields);
  const subject = interpolate(data.subject, vars);
  const unsubscribeUrl = new URL(
    `/unsubscribe/${encodeURIComponent(recipient.unsubscribeToken)}`,
    appUrl,
  ).toString();

  switch (data.channel) {
    case "email": {
      const html = await renderBroadcastEmail({
        subject,
        bodyText: interpolate(data.body, vars),
        orgName: data.orgName,
        eventName: data.eventName,
        unsubscribeUrl,
      });
      return {
        deliveryId: recipient.deliveryId,
        toAddress: recipient.registration.attendeeEmail,
        subject,
        html,
        replyTo: data.contactEmail,
        headers: unsubscribeHeaders(recipient.unsubscribeToken),
      };
    }
    default: {
      const unsupported: never = data.channel;
      throw new Error(`Unsupported channel: ${unsupported}`);
    }
  }
}

// A participant can change their email between render and enqueue; the
// enqueue then reports "stale" and the delivery is rendered again from fresh
// data. Bounded so a constantly changing row can't loop forever.
const MAX_RENDER_ROUNDS = 3;

// Queues one batch of deliveries: renders each email (React Email needs Node)
// and hands it to the Resend component, which owns batching, rate limiting
// and retries. Always reports back via finishCampaignBatch, which fails any
// delivery this action left pending before the dispatcher moves on.
export const sendBatch = internalAction({
  args: {
    campaignId: v.id("emailCampaigns"),
    batchNumber: v.number(),
    deliveryIds: v.array(v.id("emailDeliveries")),
  },
  handler: async (ctx, { campaignId, batchNumber, deliveryIds }) => {
    const failDeliveries = (ids: Id<"emailDeliveries">[], error: string) =>
      ctx.runMutation(internal.communicationsDispatch.failDeliveries, { deliveryIds: ids, error });

    try {
      const appUrl = process.env.APP_URL;
      if (!appUrl) {
        await failDeliveries(deliveryIds, "APP_URL is not configured");
        return;
      }
      if (!isResendConfigured()) {
        await failDeliveries(deliveryIds, "RESEND_API_KEY is not configured");
        return;
      }

      let remaining = deliveryIds;
      for (let round = 0; round < MAX_RENDER_ROUNDS && remaining.length > 0; round += 1) {
        const data = await loadBatch(ctx, campaignId, remaining);
        if (!data) {
          await failDeliveries(remaining, "Event no longer available");
          return;
        }
        const stale: Id<"emailDeliveries">[] = [];
        for (const recipient of data.recipients) {
          try {
            const email = await renderRecipient(data, recipient, appUrl);
            const result = await ctx.runMutation(
              internal.communicationsDispatch.enqueueDelivery,
              email,
            );
            if (result.kind === "stale") stale.push(recipient.deliveryId);
          } catch (err) {
            console.error("Campaign email could not be queued", {
              deliveryId: recipient.deliveryId,
              err,
            });
            await failDeliveries(
              [recipient.deliveryId],
              err instanceof Error ? err.message : "Send failed",
            );
          }
        }
        remaining = stale;
      }
    } catch (err) {
      console.error("Campaign batch failed", { campaignId, batchNumber, err });
    } finally {
      await ctx.runMutation(internal.communicationsDispatch.finishCampaignBatch, {
        campaignId,
        batchNumber,
      });
    }
  },
});
