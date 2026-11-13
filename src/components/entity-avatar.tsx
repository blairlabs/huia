import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { FallbackAvatar } from "@/components/fallback-avatar";
import { cssVars } from "@/lib/css-vars";

export function EntityAvatar({
  seed,
  name,
  src,
  size = 32,
}: {
  seed: string;
  name?: string;
  src?: string | null;
  size?: number;
}) {
  return (
    <Avatar style={cssVars({ "--avatar-size": `${size}px` })}>
      {src ? <AvatarImage src={src} alt={name ?? seed} /> : null}
      <AvatarFallback>
        <FallbackAvatar name={seed} size={size} />
      </AvatarFallback>
    </Avatar>
  );
}
