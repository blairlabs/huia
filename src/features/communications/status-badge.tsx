import type { Doc } from "@/convex/_generated/dataModel";
import { Badge, type BadgeProps } from "@/components/ui/badge";

type CampaignStatus = Doc<"emailCampaigns">["status"];

type BadgeVariant = BadgeProps["variant"];

const statusConfig: Record<CampaignStatus, { label: string; variant: BadgeVariant }> = {
  draft: { label: "Draft", variant: "outline" },
  scheduled: { label: "Scheduled", variant: "info" },
  sending: { label: "Sending", variant: "info" },
  sent: { label: "Sent", variant: "success" },
  canceled: { label: "Cancelled", variant: "outline" },
};

export function CampaignStatusBadge({ status }: { status: CampaignStatus }) {
  const { label, variant } = statusConfig[status];

  return <Badge variant={variant}>{label}</Badge>;
}
