import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { GeneratedAvatar } from "@/components/generated-avatar";
import { cn } from "@/lib/utils";

export function EntityAvatar({
  seed,
  name,
  src,
  className,
}: {
  seed: string;
  name?: string;
  src?: string | null;
  className?: string;
}) {
  return (
    <Avatar className={cn("@container", className)}>
      {src ? <AvatarImage src={src} alt={name ?? seed} /> : null}
      <AvatarFallback>
        <GeneratedAvatar seed={seed} name={name} />
      </AvatarFallback>
    </Avatar>
  );
}
