import { v } from "convex/values";
import { internalQuery } from "./_generated/server";

// Assembles everything an individual send needs, joining delivery → campaign →
// registration → event → org, plus the campaign's participant field snapshot
// for variable substitution. Mirrors emailData.confirmationData.
export const sendData = internalQuery({
  args: { deliveryId: v.id("emailDeliveries") },
  handler: async (ctx, { deliveryId }) => {
    const delivery = await ctx.db.get(deliveryId);
    if (!delivery) return { kind: "unavailable" as const };
    if (delivery.status !== "pending") return { kind: "already_terminal" as const };

    const campaign = await ctx.db.get(delivery.campaignId);
    if (!campaign) return { kind: "unavailable" as const };
    const registration = await ctx.db.get(delivery.registrationId);
    if (!registration) return { kind: "unavailable" as const };
    if (registration.unsubscribedAt !== undefined) return { kind: "unsubscribed" as const };
    const event = await ctx.db.get(registration.eventId);
    if (!event) return { kind: "unavailable" as const };
    const org = await ctx.db.get(event.orgId);
    if (!org) return { kind: "unavailable" as const };

    return {
      kind: "ready" as const,
      channel: campaign.channel,
      subject: campaign.subject,
      body: campaign.body,
      registration: {
        _id: registration._id,
        attendeeName: registration.attendeeName,
        attendeeEmail: registration.attendeeEmail,
        fieldValues: registration.fieldValues,
        unsubscribeToken: registration.unsubscribeToken,
      },
      fields: campaign.fields,
      eventName: event.name,
      contactEmail: event.contactEmail ?? null,
      orgName: org.name,
    };
  },
});
