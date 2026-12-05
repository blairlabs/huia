import { z } from "zod";
import { api } from "@/convex/_generated/api";
import { asId } from "@/lib/ids";

import { campaignDetailOutputSchema } from "@/features/mcp/mcp-schemas";
import {
  defineMcpTool,
  mcpToolError,
  mcpToolSuccess,
  type AnyMcpToolDefinition,
} from "@/features/mcp/mcp-tool-helpers";
import {
  WRITE_DELETE_ANNOTATIONS,
  WRITE_DELETE_OPEN_WORLD_ANNOTATIONS,
} from "@/features/mcp/mcp-write-tool-helpers";
import { fromShared } from "@/features/mcp/mcp-shared-args";
import { createCampaignArgs } from "@/shared/campaigns";
import { plainTextToRichText } from "@/shared/rich-text-plain-text";

const sendCampaignTool = defineMcpTool({
  name: "send_campaign",
  title: "Send or schedule campaign",
  description:
    "Send an email Campaign to all Participants of a published Event now, or schedule it for a future Unix epoch ms timestamp (within 1 year). Draft Events cannot send Campaigns.",
  scope: "manage",
  permission: "campaigns:manage",
  annotations: WRITE_DELETE_OPEN_WORLD_ANNOTATIONS,
  inputSchema: z.object({
    eventId: z.string().min(1).describe("The published Event id."),
    subject: fromShared(createCampaignArgs, "subject", "Email subject line."),
    body: z
      .string()
      .min(1)
      .describe(
        "Plain-text email body (blank lines separate paragraphs; single newlines create line breaks). Supports template variables like {{ name }} and active Participant Field keys.",
      ),
    scheduledFor: fromShared(
      createCampaignArgs,
      "scheduledFor",
      "Optional future Unix epoch ms timestamp to schedule delivery; omit to send immediately.",
    ),
  }),
  outputSchema: campaignDetailOutputSchema,
  fallbackError: "Could not send the campaign.",
  handler: async ({ eventId, subject, body, scheduledFor }, { convex }) => {
    const campaignId = await convex.mutation(api.communications.campaigns.createAndSend, {
      eventId: asId<"events">(eventId),
      subject,
      body: plainTextToRichText(body),
      scheduledFor,
    });

    const campaign = await convex.query(api.mcp.getCampaign, { id: campaignId });

    return campaign ? mcpToolSuccess(campaign) : mcpToolError("Campaign not found");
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
    campaignId: z.string().min(1).describe("The scheduled Campaign id to cancel."),
  }),
  outputSchema: campaignDetailOutputSchema,
  fallbackError: "Could not cancel the scheduled campaign.",
  handler: async ({ campaignId }, { convex }) => {
    await convex.mutation(api.communications.campaigns.cancelScheduled, {
      campaignId: asId<"emailCampaigns">(campaignId),
    });

    const campaign = await convex.query(api.mcp.getCampaign, { id: campaignId });

    return campaign ? mcpToolSuccess(campaign) : mcpToolError("Campaign not found");
  },
});

export function buildCampaignMcpTools(): AnyMcpToolDefinition[] {
  return [sendCampaignTool, cancelScheduledCampaignTool];
}
