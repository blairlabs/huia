import { buildCampaignMcpTools } from "@/features/mcp/mcp-campaign-tools";
import {
  buildCheckInMcpTools,
  buildCheckInSessionMcpTools,
} from "@/features/mcp/mcp-check-in-tools";
import { buildDiscountCodeMcpTools } from "@/features/mcp/mcp-discount-code-tools";
import { buildEventMcpTools } from "@/features/mcp/mcp-event-tools";
import { buildOrganizationMcpTools } from "@/features/mcp/mcp-organization-tools";
import {
  buildDisputedTicketMcpTools,
  buildRegistrationMcpTools,
} from "@/features/mcp/mcp-registration-tools";
import type { AnyMcpToolDefinition } from "@/features/mcp/mcp-tool-helpers";
import { buildWaitlistMcpTools } from "@/features/mcp/mcp-waitlist-tools";

/**
 * Build the non-image MCP write tools (plus the read-only Check-in door-list search tool), covering Events, Check-in, Participant Fields, Registrations, Waitlist, disputed Tickets, Discount Codes, Campaigns and the Organisation.
 */
export function buildWriteMcpTools(): AnyMcpToolDefinition[] {
  return [
    ...buildEventMcpTools(),
    ...buildCheckInSessionMcpTools(),
    ...buildRegistrationMcpTools(),
    ...buildWaitlistMcpTools(),
    ...buildDisputedTicketMcpTools(),
    ...buildDiscountCodeMcpTools(),
    ...buildCampaignMcpTools(),
    ...buildCheckInMcpTools(),
    ...buildOrganizationMcpTools(),
  ];
}
