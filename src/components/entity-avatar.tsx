import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { GeneratedAvatar } from "@/components/generated-avatar";
import { cn } from "@/lib/utils";

/**
 * Avatar for a user or org: shows their image when available, otherwise a
 * locally generated gradient + initials fallback.
 */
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
    <Avatar className={cn("size-8 overflow-hidden", className)}>
      {src ? <AvatarImage src={src} alt={name ?? seed} /> : null}
      <AvatarFallback className="p-0">
        <GeneratedAvatar seed={seed} name={name} />
      </AvatarFallback>
    </Avatar>
  );
}
