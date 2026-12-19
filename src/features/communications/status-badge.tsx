import type { Doc } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import type { BadgeProps } from "@/components/ui/badge";

type CampaignStatus = Doc<"emailCampaigns">["status"];

type BadgeVariant = BadgeProps["variant"];

const statusConfig: Record<CampaignStatus, { label: string; variant: BadgeVariant }> = {
  scheduled: { label: "Scheduled", variant: "info" },
  sending: { label: "Sending", variant: "info" },
  sent: { label: "Sent", variant: "success" },
  canceled: { label: "Cancelled", variant: "outline" },
};

/**
 * Badge displaying a Campaign's status with its label and visual tone.
 */
export function CampaignStatusBadge({ status }: { status: CampaignStatus }) {
  const { label, variant } = statusConfig[status];

  return <Badge variant={variant}>{label}</Badge>;
}
