import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";

function appMonogram(name: string): string {
  const first = name.trim().charAt(0).toUpperCase();

  return first || "?";
}

export function AssistantAvatar({
  name,
  iconUrl,
  size = "md",
  className,
}: {
  name: string;
  iconUrl: string | null;
  size?: "sm" | "md";
  className?: string;
}) {
  const isLarge = size === "md";

  return (
    <Avatar
      aria-hidden="true"
      className={cn(
        "border bg-background shadow-xs/5",
        isLarge ? "size-11 rounded-xl text-base" : "size-8 rounded-lg text-sm",
        className,
      )}
    >
      {iconUrl ? (
        <AvatarImage
          src={iconUrl}
          alt=""
          referrerPolicy="no-referrer"
          className={cn("object-contain", isLarge ? "p-1.5" : "p-1")}
        />
      ) : null}
      <AvatarFallback className="bg-muted/60 font-semibold tracking-tight text-foreground">
        {appMonogram(name)}
      </AvatarFallback>
    </Avatar>
  );
}
