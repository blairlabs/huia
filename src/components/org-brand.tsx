import { EntityAvatar } from "@/components/entity-avatar";
import { cn } from "@/lib/utils";

export function OrgBrand({
  org,
  className,
}: {
  org: { _id: string; name: string; logoUrl?: string | null };
  className?: string;
}) {
  return (
    <div className={cn("flex items-center gap-2 font-semibold tracking-tight", className)}>
      <EntityAvatar
        seed={org._id}
        name={org.name}
        src={org.logoUrl}
        className="size-6 rounded-md"
      />
      <span>{org.name}</span>
    </div>
  );
}
