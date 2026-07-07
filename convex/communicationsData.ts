import { v } from "convex/values";
import { internalQuery } from "./_generated/server";

// Assembles everything an individual send needs, joining delivery → campaign →
// registration → event → org, plus the campaign's participant field snapshot
// for variable substitution. Mirrors emailData.confirmationData.
export const sendData = internalQuery({
  args: { deliveryId: v.id("emailDeliveries") },
  handler: async (ctx, { deliveryId }) => {
    const delivery = await ctx.db.get(deliveryId);
    if (!delivery) return null;
    const campaign = await ctx.db.get(delivery.campaignId);
    if (!campaign) return null;
    const registration = await ctx.db.get(delivery.registrationId);
    if (!registration) return null;
    // Skip if the attendee unsubscribed after dispatch enumerated them.
    if (registration.unsubscribedAt !== undefined) return null;
    const event = await ctx.db.get(registration.eventId);
    if (!event) return null;
    const org = await ctx.db.get(event.orgId);
    if (!org) return null;

    return {
      channel: campaign.channel,
      subject: campaign.subject,
      body: campaign.body,
      registration: {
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
