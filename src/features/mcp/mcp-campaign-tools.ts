import { z } from "zod";
import { api } from "@/convex/_generated/api";
import { asId } from "@/lib/ids";

import { campaignDetailOutputSchema } from "@/features/mcp/mcp-schemas";
import {
  defineMcpTool,
  mcpToolError,
  mcpToolSuccess,
  mcpId,
} from "@/features/mcp/mcp-tool-helpers";
import type { AnyMcpToolDefinition } from "@/features/mcp/mcp-tool-helpers";
import {
  emailsQueuedOutputSchemaDescribed,
  WRITE_DELETE_ANNOTATIONS,
  WRITE_DELETE_OPEN_WORLD_ANNOTATIONS,
} from "@/features/mcp/mcp-write-tool-helpers";
import { createCampaignArgs } from "@/shared/campaigns";
import { plainTextToRichText } from "@/shared/rich-text-plain-text";

const sendCampaignTool = defineMcpTool({
  name: "send_campaign",
  title: "Send or schedule campaign",
  description:
    "Send an email Campaign to the registered Participants (not the Waitlist) of a published Event now, or schedule it for a future Unix epoch ms timestamp (within 1 year). Draft Events cannot send Campaigns.",
  scope: "manage",
  permission: "campaigns:manage",
  annotations: WRITE_DELETE_OPEN_WORLD_ANNOTATIONS,
  inputSchema: z.object({
    eventId: mcpId(),
    subject: createCampaignArgs.shape.subject,
    body: z
      .string()
      .min(1)
      .describe(
        "Plain text: blank lines separate paragraphs, single newlines break lines. Supports {{ name }} and active Participant Field keys.",
      ),
    scheduledFor: createCampaignArgs.shape.scheduledFor.describe(
      "Future epoch ms; omit to send now.",
    ),
  }),
  outputSchema: campaignDetailOutputSchema.extend(
    emailsQueuedOutputSchemaDescribed(
      "Registrations minus suppressed addresses; an estimate when many are suppressed.",
    ).shape,
  ),
  fallbackError:
    "Could not send the campaign. It may have been sent or scheduled; check list_campaigns before trying again.",
  ids: { eventId: "events" },
  handler: async ({ eventId, subject, body, scheduledFor }, { convex }) => {
    const { campaignId, emailsQueued } = await convex.mutation(
      api.communications.campaigns.createAndSend,
      {
        eventId: asId<"events">(eventId),
        subject,
        body: plainTextToRichText(body),
        scheduledFor,
      },
    );

    const campaign = await convex.query(api.mcp.getCampaign, { id: campaignId });

    return campaign
      ? mcpToolSuccess({ ...campaign, emailsQueued })
      : mcpToolError("Campaign not found. Check the id with list_campaigns.");
  },
});

const cancelScheduledCampaignTool = defineMcpTool({
  name: "cancel_scheduled_campaign",
  title: "Cancel scheduled campaign",
  description: "Cancel a scheduled Campaign before it starts sending.",
  scope: "manage",
  permission: "campaigns:manage",
  annotations: WRITE_DELETE_ANNOTATIONS,
  inputSchema: z.object({
    campaignId: mcpId(),
  }),
  outputSchema: campaignDetailOutputSchema,
  fallbackError:
    "Could not cancel the scheduled campaign. It may have been cancelled; check list_campaigns before trying again.",
  ids: { campaignId: "emailCampaigns" },
  handler: async ({ campaignId }, { convex }) => {
    await convex.mutation(api.communications.campaigns.cancelScheduled, {
      campaignId: asId<"emailCampaigns">(campaignId),
    });

    const campaign = await convex.query(api.mcp.getCampaign, { id: campaignId });

    return campaign
      ? mcpToolSuccess(campaign)
      : mcpToolError("Campaign not found. Check the id with list_campaigns.");
  },
});

/**
 * Build the MCP tools that send or schedule an email Campaign and cancel a scheduled Campaign.
 */
export function buildCampaignMcpTools(): AnyMcpToolDefinition[] {
  return [sendCampaignTool, cancelScheduledCampaignTool];
}
