import type { Doc } from "@/convex/_generated/dataModel";
import type { badgeVariants } from "@/components/ui/badge";
import { Badge } from "@/components/ui/badge";
import type { VariantProps } from "class-variance-authority";

type CampaignStatus = Doc<"emailCampaigns">["status"];

type BadgeVariant = VariantProps<typeof badgeVariants>["variant"];

const statusConfig: Record<CampaignStatus, { label: string; variant: BadgeVariant }> = {
  draft: { label: "Draft", variant: "outline" },
  scheduled: { label: "Scheduled", variant: "secondary" },
  sending: { label: "Sending", variant: "secondary" },
  sent: { label: "Sent", variant: "default" },
  canceled: { label: "Cancelled", variant: "outline" },
};

export function CampaignStatusBadge({ status }: { status: CampaignStatus }) {
  const { label, variant } = statusConfig[status];

  return <Badge variant={variant}>{label}</Badge>;
}
