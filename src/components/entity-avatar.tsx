import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { FallbackAvatar } from "@/components/fallback-avatar";
import { cssVars } from "@/lib/css-vars";
import { cn } from "@/lib/utils";

export function EntityAvatar({
  seed,
  name,
  src,
  size = 32,
  variant = "default",
}: {
  seed: string;
  name?: string;
  src?: string | null;
  size?: number;
  variant?: "default" | "app";
}) {
  const app = variant === "app";

  return (
    <Avatar
      style={cssVars({ "--avatar-size": `${size}px` })}
      className={cn(app && "rounded-[22%] border bg-background shadow-xs/5")}
    >
      {src ? (
        <AvatarImage
          src={src}
          alt={name ?? seed}
          referrerPolicy={app ? "no-referrer" : undefined}
          className={cn(app && "object-contain p-[12%]")}
        />
      ) : null}
      <AvatarFallback>
        <FallbackAvatar name={seed} size={size} className={cn(app && "rounded-[inherit]")} />
      </AvatarFallback>
    </Avatar>
  );
}
