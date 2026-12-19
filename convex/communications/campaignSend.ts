"use node";

import { ConvexError, v } from "convex/values";
import { internal } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { internalAction, type ActionCtx } from "@/convex/_generated/server";
import { renderBroadcastEmail } from "@/convex/communications/emails/broadcast";
import type { EmailBrand } from "@/convex/lib/emailBrand";
import { memberAction } from "@/convex/lib/functions";
import { isEmailConfigured, sendEmail } from "@/convex/lib/resend";
import { richTextContent } from "@/convex/lib/richText";
import { parseOrThrow, validationError } from "@/convex/lib/zodMutations";
import { campaignBodyError, campaignSubjectSchema } from "@/shared/campaigns";
import { casesHandled } from "@/shared/defects";
import type { EmailSuppressionReason } from "@/shared/email-suppression";
import { buildTestVariableMap, buildVariableMap, interpolate } from "@/shared/template-variables";

type BatchSendData = NonNullable<Awaited<ReturnType<typeof loadBatch>>>;

type Recipient = BatchSendData["recipients"][number];

async function loadBatch(
  ctx: ActionCtx,
  campaignId: Id<"emailCampaigns">,
  deliveryIds: Id<"emailDeliveries">[],
) {
  return await ctx.runQuery(internal.communications.campaignDispatch.batchSendData, {
    campaignId,
    deliveryIds,
  });
}

async function renderRecipient(data: BatchSendData, recipient: Recipient) {
  const vars = buildVariableMap(recipient.registration, data.fields);
  const subject = interpolate(data.subject, vars);

  const html = await renderBroadcastEmail({
    subject,
    body: data.body,
    vars,
    brand: data.brand,
    eventName: data.eventName,
  });

  return {
    deliveryId: recipient.deliveryId,
    toAddress: recipient.registration.attendeeEmail,
    subject,
    html,
    replyTo: data.contactEmail,
  };
}

const MAX_RENDER_ROUNDS = 3;

/** Render and enqueue a batch of Campaign emails, retrying up to three rounds when a Participant's email changes mid-flight and always finishing the batch. */
export const sendBatch = internalAction({
  args: {
    campaignId: v.id("emailCampaigns"),
    batchNumber: v.number(),
    deliveryIds: v.array(v.id("emailDeliveries")),
  },
  handler: async (ctx, { campaignId, batchNumber, deliveryIds }) => {
    const failDeliveries = (ids: Id<"emailDeliveries">[], error: string) =>
      ctx.runMutation(internal.communications.campaignDispatch.failDeliveries, {
        deliveryIds: ids,
        error,
      });

    try {
      if (!isEmailConfigured()) {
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
            const email = await renderRecipient(data, recipient);

            const result = await ctx.runMutation(
              internal.communications.campaignDispatch.enqueueDelivery,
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
    } finally {
      await ctx.runMutation(internal.communications.campaignDispatch.finishCampaignBatch, {
        campaignId,
        batchNumber,
      });
    }
  },
});

type PreparedTestSend =
  | { kind: "event-not-found" }
  | { kind: "event-not-public" }
  | { kind: "suppressed"; reason: EmailSuppressionReason }
  | { kind: "rate-limited" }
  | { kind: "org-missing" }
  | {
      kind: "ready";
      eventName: string;
      contactEmail: string | null;
      brand: EmailBrand;
      fields: { key: string; label: string }[];
    };

type SendTestResult =
  | { status: "sent"; to: string }
  | { status: "suppressed"; reason: EmailSuppressionReason; to: string };

/** Render and send a `[Test]` Campaign email to the requesting member's address after validating permissions, rate limits, and address suppression. */
export const sendTest = memberAction({
  permission: "campaigns:manage",
  args: {
    eventId: v.id("events"),
    subject: v.string(),
    body: richTextContent,
  },
  handler: async (ctx, args): Promise<SendTestResult> => {
    const parsedSubject = parseOrThrow(campaignSubjectSchema, args.subject);
    const bodyError = campaignBodyError(args.body);

    if (bodyError) throw validationError(["body"], bodyError);

    if (!isEmailConfigured()) {
      throw new ConvexError("Email delivery is not configured");
    }

    const prepared: PreparedTestSend = await ctx.runMutation(
      internal.communications.campaigns.prepareTestSend,
      {
        eventId: args.eventId,
        orgId: ctx.org._id,
        userId: ctx.user._id,
        toAddress: ctx.user.email,
      },
    );

    switch (prepared.kind) {
      case "event-not-found":
        throw new ConvexError("Event not found");
      case "event-not-public":
        throw new ConvexError("Publish the event before emailing participants");
      case "rate-limited":
        throw new ConvexError("You've sent too many test emails. Try again in a few minutes.");
      case "org-missing":
        throw new ConvexError("Organisation not found");
      case "suppressed":
        return { status: "suppressed" as const, reason: prepared.reason, to: ctx.user.email };
      case "ready":
        break;
      default:
        return casesHandled(prepared);
    }

    const vars = buildTestVariableMap(
      { name: ctx.user.name, email: ctx.user.email },
      prepared.fields,
    );

    const subject = `[Test] ${interpolate(parsedSubject, vars)}`;

    const html = await renderBroadcastEmail({
      subject,
      body: args.body,
      vars,
      brand: prepared.brand,
      eventName: prepared.eventName,
    });

    const sent = await sendEmail(ctx, {
      to: ctx.user.email,
      toName: ctx.user.name,
      replyTo: prepared.contactEmail,
      subject,
      html,
      seed: {
        purpose: "campaign-test",
        eventId: args.eventId,
        userId: ctx.user._id,
        testId: crypto.randomUUID(),
      },
    });

    if ("suppressed" in sent) {
      return { status: "suppressed" as const, reason: sent.suppressed, to: ctx.user.email };
    }

    return { status: "sent" as const, to: ctx.user.email };
  },
});
