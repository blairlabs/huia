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

// Queues one batch of deliveries: renders each email (React Email needs Node)
// and hands it to the Resend component, which owns batching, rate limiting
// and retries. Always reports back via finishCampaignBatch so the dispatcher
// moves on to the next batch even if this one fails.
export const sendBatch = internalAction({
  args: {
    campaignId: v.id("emailCampaigns"),
    deliveryIds: v.array(v.id("emailDeliveries")),
    nextCursor: v.union(v.string(), v.null()),
  },
  handler: async (ctx, { campaignId, deliveryIds, nextCursor }) => {
    let skipped = 0;
    const failAll = (error: string, ids: Id<"emailDeliveries">[]) =>
      ctx.runMutation(internal.communicationsDispatch.failDeliveries, { deliveryIds: ids, error });

    try {
      const appUrl = process.env.APP_URL;
      if (!appUrl) {
        await failAll("APP_URL is not configured", deliveryIds);
        return;
      }
      if (!isResendConfigured()) {
        await failAll("RESEND_API_KEY is not configured", deliveryIds);
        return;
      }
      const data = await loadBatch(ctx, campaignId, deliveryIds);
      if (!data) {
        await failAll("Event no longer available", deliveryIds);
        return;
      }

      const found = new Set<Id<"emailDeliveries">>(data.recipients.map((r) => r.deliveryId));
      const missing = deliveryIds.filter((id) => !found.has(id));
      if (missing.length > 0) await failAll("Participant no longer registered", missing);

      for (const recipient of data.recipients) {
        try {
          const email = await renderRecipient(data, recipient, appUrl);
          const result = await ctx.runMutation(
            internal.communicationsDispatch.enqueueDelivery,
            email,
          );
          if (result.kind === "skipped") skipped += 1;
        } catch (err) {
          console.error("Campaign email could not be queued", {
            deliveryId: recipient.deliveryId,
            err,
          });
          await failAll(err instanceof Error ? err.message : "Send failed", [recipient.deliveryId]);
        }
      }
    } finally {
      await ctx.runMutation(internal.communicationsDispatch.finishCampaignBatch, {
        campaignId,
        nextCursor,
        skipped,
      });
    }
  },
});
