import type { toPublicOrg } from "@/convex/organizations";
import { EntityAvatar } from "@/components/entity-avatar";
import { Row } from "@/components/layout";
import { Text } from "@/components/text";
import { cn } from "@/lib/utils";

export function OrgBrand({
  org,
  className,
}: {
  org: Pick<Awaited<ReturnType<typeof toPublicOrg>>, "_id" | "name" | "iconUrl">;
  className?: string;
}) {
  return (
    <Row gap={2} className={cn("font-semibold tracking-tight", className)}>
      <EntityAvatar seed={org._id} name={org.name} src={org.iconUrl} size={24} />
      <Text variant="muted" className="text-sm font-semibold tracking-tight text-foreground">
        {org.name}
      </Text>
    </Row>
  );
}
