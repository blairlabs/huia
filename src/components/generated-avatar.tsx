import { useMemo } from "react";
import { cn } from "@/lib/utils";

export function GeneratedAvatar({
  seed,
  name,
  className,
}: {
  seed: string;
  name?: string;
  className?: string;
}) {
  const { from, to, initials } = useMemo(() => {
    let hash = 0;

    for (let i = 0; i < seed.length; i++) hash = (hash << 5) - hash + seed.charCodeAt(i);
    const hue = Math.abs(hash) % 360;
    const trimmed = (name ?? seed).trim();
    const parts = trimmed.split(/\s+/).filter(Boolean);

    const letters = parts.length
      ? parts
          .slice(0, 2)
          .map((p) => p[0].toUpperCase())
          .join("")
      : trimmed.slice(0, 2).toUpperCase();

    return {
      from: `hsl(${hue} 70% 55%)`,
      to: `hsl(${(hue + 50) % 360} 70% 45%)`,
      initials: letters || "?",
    };
  }, [seed, name]);

  return (
    <span
      aria-hidden
      className={cn(
        "flex size-full items-center justify-center rounded-[inherit] text-[35cqi] font-semibold leading-none text-white",
        className,
      )}
      style={{ backgroundImage: `linear-gradient(135deg, ${from}, ${to})` }}
    >
      {initials}
    </span>
  );
}
